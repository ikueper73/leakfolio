import { readFile } from 'node:fs/promises';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  blindIndex,
  D1RateLimiter,
  D1SubscriptionStore,
  decryptSubscription,
  type D1DatabaseLike,
  type SubscriptionKeys,
} from '../workers/email/cloudflare';
import {
  createSubscriptionHandler,
  type PendingSubscription,
} from '../workers/email/handler';
import worker from '../workers/email/index';
import { RecordingEmailGateway } from './fixtures/email-fakes';

const START = new Date('2026-01-01T00:00:00.000Z');
const SITE_URL = 'https://alerts.example.test';
const keys: SubscriptionKeys = {
  encryptionKey: new Uint8Array(32).fill(1),
  indexKey: new Uint8Array(32).fill(2),
};

type TestD1 = D1DatabaseLike & { exec(query: string): Promise<unknown> };

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return hex(new Uint8Array(digest));
}

function pending(overrides: Partial<PendingSubscription> = {}): PendingSubscription {
  return {
    id: '123e4567-e89b-42d3-a456-426614174000',
    email: 'user@example.com',
    service_ids: ['acme-corp'],
    category_ids: ['software'],
    locale: 'de',
    token_hash: 'a'.repeat(64),
    unsubscribe_token_hash: 'b'.repeat(64),
    created_at: START.toISOString(),
    expires_at: new Date(START.getTime() + 3_600_000).toISOString(),
    ...overrides,
  };
}

async function count(db: TestD1, table: string): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first<{ count: number }>();
  return row?.count ?? 0;
}

let miniflare: Miniflare | undefined;
let db: TestD1;
let store: D1SubscriptionStore;

beforeAll(async () => {
  miniflare = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: 'export default { fetch() { return new Response("ok") } }',
    d1Databases: ['DB'],
  }));
  db = await miniflare.getD1Database('DB') as unknown as TestD1;
  const migration = await readFile(new URL('../workers/email/migrations/0001_initial.sql', import.meta.url), 'utf8');
  for (const statement of migration.split(';').map((part) => part.trim()).filter(Boolean)) {
    await db.prepare(statement).run();
  }
  store = new D1SubscriptionStore(db, keys);
});

afterAll(async () => {
  await miniflare?.dispose();
});

beforeEach(async () => {
  await db.batch([
    db.prepare('DELETE FROM pending_subscriptions'),
    db.prepare('DELETE FROM subscriptions'),
    db.prepare('DELETE FROM rate_limits'),
  ]);
});

describe('D1SubscriptionStore', () => {
  it('encrypts subscription payloads and stores only a keyed email blind index', async () => {
    const record = pending();
    await store.savePending(record);

    const row = await db.prepare('SELECT * FROM pending_subscriptions').first<{
      email_index: string;
      payload: string;
    }>();
    expect(row).not.toBeNull();
    if (!row) throw new Error('expected a stored row');
    expect(row.payload).not.toContain(record.email);
    expect(row.email_index).not.toContain(record.email);
    expect(row.email_index).toBe(await blindIndex(`subscription-email:${record.email}`, keys.indexKey));
    await expect(decryptSubscription(row.payload, keys.encryptionKey)).resolves.toEqual({
      email: record.email,
      service_ids: record.service_ids,
      category_ids: record.category_ids,
      locale: record.locale,
    });

    await store.savePending(pending({
      id: '223e4567-e89b-42d3-a456-426614174000',
      token_hash: 'c'.repeat(64),
      unsubscribe_token_hash: 'd'.repeat(64),
    }));
    expect(await count(db, 'pending_subscriptions')).toBe(1);
  });

  it('confirms atomically, prevents replay, and decrypts confirmed records for the dispatcher', async () => {
    const record = pending();
    await store.savePending(record);
    const confirmedAt = new Date(START.getTime() + 60_000);

    const confirmed = await store.confirmToken(record.token_hash, confirmedAt);

    expect(confirmed?.email).toBe(record.email);
    expect(confirmed?.confirmed_at).toBe(confirmedAt.toISOString());
    expect(confirmed?.last_activity_at).toBe(confirmedAt.toISOString());
    expect(await count(db, 'pending_subscriptions')).toBe(0);
    expect(await count(db, 'subscriptions')).toBe(1);
    await expect(store.confirmToken(record.token_hash, confirmedAt)).resolves.toBeNull();
    expect(await count(db, 'subscriptions')).toBe(1);
    await expect(store.listConfirmed()).resolves.toEqual([confirmed]);

    const raw = await db.prepare('SELECT payload FROM subscriptions').first<{ payload: string }>();
    expect(raw?.payload).not.toContain(record.email);
  });

  it('consumes an expired token without creating a subscription', async () => {
    const record = pending();
    await store.savePending(record);

    await expect(store.confirmToken(
      record.token_hash,
      new Date(START.getTime() + 3_600_000),
    )).resolves.toBeNull();

    expect(await count(db, 'pending_subscriptions')).toBe(0);
    expect(await count(db, 'subscriptions')).toBe(0);
  });

  it('updates an existing confirmed subscription after a new double opt-in', async () => {
    const first = pending();
    await store.savePending(first);
    await store.confirmToken(first.token_hash, START);
    const second = pending({
      id: '223e4567-e89b-42d3-a456-426614174000',
      service_ids: ['other-service'],
      token_hash: 'c'.repeat(64),
      unsubscribe_token_hash: 'd'.repeat(64),
    });
    await store.savePending(second);

    const confirmed = await store.confirmToken(second.token_hash, new Date(START.getTime() + 60_000));

    expect(confirmed?.service_ids).toEqual(['other-service']);
    expect(confirmed?.unsubscribe_token_hash).toBe(second.unsubscribe_token_hash);
    expect(await store.listConfirmed()).toHaveLength(1);
  });

  it('deletes pending and confirmed records by unsubscribe token hash', async () => {
    const record = pending();
    await store.savePending(record);
    await expect(store.deleteByUnsubscribeToken(record.unsubscribe_token_hash)).resolves.toBe(true);
    await expect(store.deleteByUnsubscribeToken(record.unsubscribe_token_hash)).resolves.toBe(false);
    expect(await count(db, 'pending_subscriptions')).toBe(0);

    await store.savePending(record);
    await store.confirmToken(record.token_hash, START);
    await expect(store.deleteByUnsubscribeToken(record.unsubscribe_token_hash)).resolves.toBe(true);
    expect(await count(db, 'subscriptions')).toBe(0);
  });

  it('updates activity so the alert dispatcher can preserve active subscriptions', async () => {
    const record = pending();
    await store.savePending(record);
    await store.confirmToken(record.token_hash, START);
    const activeAt = new Date(START.getTime() + 80 * 86_400_000);

    await expect(store.markActive([record.id], activeAt)).resolves.toBe(1);
    await expect(store.markActive([], activeAt)).resolves.toBe(0);

    const now = new Date(START.getTime() + 91 * 86_400_000);
    const cutoff = new Date(now.getTime() - 90 * 86_400_000);
    const result = await store.deleteInactive(cutoff, now);
    expect(result.subscriptions).toBe(0);
    expect((await store.listConfirmed())[0]?.last_activity_at).toBe(activeAt.toISOString());
  });

  it('deletes inactive subscriptions, expired pending records, and old rate-limit windows', async () => {
    const record = pending();
    await store.savePending(record);
    await store.confirmToken(record.token_hash, START);
    await store.savePending(pending({
      id: '223e4567-e89b-42d3-a456-426614174000',
      email: 'pending@example.com',
      token_hash: 'c'.repeat(64),
      unsubscribe_token_hash: 'd'.repeat(64),
    }));
    const now = new Date(START.getTime() + 91 * 86_400_000);
    await db.batch([
      db.prepare('INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)')
        .bind('old', now.getTime() - 3 * 86_400_000),
      db.prepare('INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)')
        .bind('recent', now.getTime()),
    ]);

    const result = await store.deleteInactive(
      new Date(now.getTime() - 90 * 86_400_000),
      now,
    );

    expect(result).toEqual({ subscriptions: 1, pending: 1, rateLimits: 1 });
    expect(await count(db, 'subscriptions')).toBe(0);
    expect(await count(db, 'pending_subscriptions')).toBe(0);
    expect(await count(db, 'rate_limits')).toBe(1);
  });
});

describe('D1RateLimiter', () => {
  it('enforces fixed-window client limits without storing raw IP addresses', async () => {
    const limiter = new D1RateLimiter(db, keys.indexKey);
    const request = new Request(SITE_URL, { headers: { 'cf-connecting-ip': '192.0.2.10' } });

    for (let index = 0; index < 5; index += 1) {
      expect((await limiter.check(request, 'subscribe', START)).allowed).toBe(true);
    }
    const blocked = await limiter.check(request, 'subscribe', START);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfter).toBeGreaterThan(0);
    expect((await limiter.check(new Request(SITE_URL, {
      headers: { 'cf-connecting-ip': '192.0.2.11' },
    }), 'subscribe', START)).allowed).toBe(true);

    const row = await db.prepare('SELECT key FROM rate_limits LIMIT 1').first<{ key: string }>();
    expect(row?.key).not.toContain('192.0.2.10');
    await expect(limiter.check(new Request(SITE_URL, {
      headers: { 'x-forwarded-for': '192.0.2.99' },
    }), 'subscribe', START)).rejects.toThrow('trusted rate-limit identity');
    expect((await limiter.check(request, 'subscribe', new Date(START.getTime() + 900_000))).allowed).toBe(true);
  });

  it('enforces a separate per-email limit', async () => {
    const limiter = new D1RateLimiter(db, keys.indexKey);
    const request = new Request(SITE_URL);

    for (let index = 0; index < 3; index += 1) {
      expect((await limiter.check(request, 'subscribe-email', START, 'user@example.com')).allowed).toBe(true);
    }
    expect((await limiter.check(request, 'subscribe-email', START, 'user@example.com')).allowed).toBe(false);
    expect((await limiter.check(request, 'subscribe-email', START, 'other@example.com')).allowed).toBe(true);
  });
});

describe('complete flow with local D1', () => {
  it('subscribes, confirms, and unsubscribes through the real store adapter', async () => {
    const gateway = new RecordingEmailGateway();
    const handle = createSubscriptionHandler({
      store,
      gateway,
      rateLimiter: new D1RateLimiter(db, keys.indexKey),
      siteUrl: new URL(SITE_URL),
      now: () => START,
    });
    const subscribe = await handle(new Request(`${SITE_URL}/api/subscriptions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.20' },
      body: JSON.stringify({
        email: 'user@example.com',
        service_ids: ['acme-corp'],
        category_ids: ['software'],
        locale: 'de',
      }),
    }));
    expect(subscribe.status).toBe(202);
    const message = gateway.sent[0];
    if (!message) throw new Error('expected a confirmation message');

    const preview = await handle(new Request(message.confirmationUrl, {
      headers: { 'cf-connecting-ip': '192.0.2.20' },
    }));
    expect(preview.status).toBe(200);
    expect(await store.listConfirmed()).toHaveLength(0);

    const confirmed = await handle(new Request(message.confirmationUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'cf-connecting-ip': '192.0.2.20',
      },
      body: 'confirm=1',
    }));
    expect(confirmed.status).toBe(200);
    expect(await store.listConfirmed()).toHaveLength(1);

    const unsubscribed = await handle(new Request(message.unsubscribeUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'cf-connecting-ip': '192.0.2.20',
      },
      body: 'List-Unsubscribe=One-Click',
    }));
    expect(unsubscribed.status).toBe(200);
    expect(await store.listConfirmed()).toHaveLength(0);
  });

  it('allows confirmation and unsubscribe while new subscriptions and sending are disabled', async () => {
    const token = '1'.repeat(64);
    const unsubscribeToken = '2'.repeat(64);
    const current = new Date();
    await store.savePending(pending({
      token_hash: await sha256Hex(token),
      unsubscribe_token_hash: await sha256Hex(unsubscribeToken),
      created_at: current.toISOString(),
      expires_at: new Date(current.getTime() + 3_600_000).toISOString(),
    }));
    const env = {
      DB: db,
      SUBSCRIPTIONS_ENABLED: 'false',
      EMAIL_SEND_ENABLED: 'false',
      SUBSCRIPTION_ENCRYPTION_KEY: hex(keys.encryptionKey),
      SUBSCRIPTION_INDEX_KEY: hex(keys.indexKey),
    };

    const confirmed = await worker.fetch(new Request(
      `${SITE_URL}/api/subscriptions/confirm?token=${token}&locale=de`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'cf-connecting-ip': '192.0.2.30',
        },
        body: 'confirm=1',
      },
    ), env);
    expect(confirmed.status).toBe(200);
    expect(await store.listConfirmed()).toHaveLength(1);

    const unsubscribed = await worker.fetch(new Request(
      `${SITE_URL}/api/subscriptions/unsubscribe?token=${unsubscribeToken}&locale=de`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'cf-connecting-ip': '192.0.2.30',
        },
        body: 'List-Unsubscribe=One-Click',
      },
    ), env);
    expect(unsubscribed.status).toBe(200);
    expect(await store.listConfirmed()).toHaveLength(0);

    const subscribe = await worker.fetch(new Request(`${SITE_URL}/api/subscriptions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'user@example.com' }),
    }), env);
    expect(subscribe.status).toBe(503);
  });

  it('runs the scheduled 90-day deletion through the default Worker', async () => {
    const record = pending();
    await store.savePending(record);
    await store.confirmToken(record.token_hash, START);
    const now = new Date(START.getTime() + 91 * 86_400_000);

    await worker.scheduled({ scheduledTime: now.getTime() }, {
      DB: db,
      SUBSCRIPTIONS_ENABLED: 'false',
      EMAIL_SEND_ENABLED: 'false',
      SUBSCRIPTION_ENCRYPTION_KEY: hex(keys.encryptionKey),
      SUBSCRIPTION_INDEX_KEY: hex(keys.indexKey),
    });

    expect(await store.listConfirmed()).toHaveLength(0);
  });
});
