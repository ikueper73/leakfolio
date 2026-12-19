import { describe, expect, it } from 'vitest';
import {
  createSubscriptionHandler,
  type PendingSubscription,
} from '../workers/email/handler';
import worker from '../workers/email/index';
import {
  InMemoryRateLimiter,
  InMemorySubscriptionStore,
  RecordingEmailGateway,
} from './fixtures/email-fakes';
import de from '../locales/de.json';

const SITE_URL = 'https://alerts.example.test';
const START = new Date('2025-06-01T12:00:00.000Z');
const DEFAULT_TTL_MS = 86_400_000;

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function setup(options: {
  tokenTtlSeconds?: number;
  siteUrl?: string;
  rateLimiter?: InMemoryRateLimiter;
} = {}) {
  let currentTimeMs = START.getTime();
  const store = new InMemorySubscriptionStore();
  const gateway = new RecordingEmailGateway();
  const handle = createSubscriptionHandler({
    store,
    gateway,
    rateLimiter: options.rateLimiter,
    siteUrl: new URL(options.siteUrl ?? SITE_URL),
    now: () => new Date(currentTimeMs),
    tokenTtlSeconds: options.tokenTtlSeconds,
  });
  return {
    store,
    gateway,
    handle,
    advanceTime(ms: number): void {
      currentTimeMs += ms;
    },
  };
}

function postSubscriptions(
  body: string,
  headers: Record<string, string> = {
    'content-type': 'application/json',
    'cf-connecting-ip': '192.0.2.1',
  },
): Request {
  return new Request(`${SITE_URL}/api/subscriptions`, {
    method: 'POST',
    headers,
    body,
  });
}

function validBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    email: 'user@example.com',
    service_ids: ['acme-corp'],
    category_ids: ['software'],
    locale: 'de',
    ...overrides,
  });
}

function rateLimitConfig(subscribe = 5, subscribeEmail = 3) {
  return {
    subscribe: { limit: subscribe, windowSeconds: 900 },
    'subscribe-email': { limit: subscribeEmail, windowSeconds: 3600 },
    confirm: { limit: 30, windowSeconds: 900 },
    unsubscribe: { limit: 30, windowSeconds: 900 },
  };
}

function confirmPost(url: string | URL): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'cf-connecting-ip': '192.0.2.1',
    },
    body: 'confirm=1',
  });
}

function confirmRequest(token: string | null): Request {
  const url = new URL(`${SITE_URL}/api/subscriptions/confirm`);
  if (token !== null) url.searchParams.set('token', token);
  return confirmPost(url);
}

function confirmUrlRequest(confirmationUrl: string): Request {
  return confirmPost(confirmationUrl);
}

function tokenFromConfirmationUrl(confirmationUrl: string): string {
  const token = new URL(confirmationUrl).searchParams.get('token');
  if (token === null) throw new Error('confirmation URL carries no token');
  return token;
}

async function responseJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

describe('POST /api/subscriptions', () => {
  it('accepts a valid subscription with 202 and queues a confirmation email', async () => {
    const { handle, store, gateway } = setup();

    const response = await handle(postSubscriptions(validBody()));

    expect(response.status).toBe(202);
    expect(await responseJson(response)).toEqual({ status: 'pending' });
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');

    expect(store.size).toBe(1);
    const record = store.all()[0];
    expect(record).toBeDefined();
    if (record === undefined) throw new Error('expected one pending record');
    expect(record.email).toBe('user@example.com');
    expect(record.service_ids).toEqual(['acme-corp']);
    expect(record.category_ids).toEqual(['software']);
    expect(record.locale).toBe('de');
    expect(record.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(record.created_at).toBe(START.toISOString());
    expect(record.expires_at).toBe(new Date(START.getTime() + DEFAULT_TTL_MS).toISOString());

    expect(gateway.sent).toHaveLength(1);
    const message = gateway.sent[0];
    if (message === undefined) throw new Error('expected one confirmation email');
    expect(message.email).toBe('user@example.com');
    expect(message.locale).toBe('de');
  });

  it('stores only the SHA-256 hash of the token, never the raw token', async () => {
    const { handle, store, gateway } = setup();

    await handle(postSubscriptions(validBody()));

    const record = store.all()[0];
    const message = gateway.sent[0];
    if (record === undefined || message === undefined) {
      throw new Error('expected a stored record and a sent confirmation');
    }
    const token = tokenFromConfirmationUrl(message.confirmationUrl);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(record.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.token_hash).toBe(await sha256Hex(token));
    expect(record.token_hash).not.toBe(token);
    // The raw token must not appear anywhere in the persisted record.
    expect(JSON.stringify(record)).not.toContain(token);
    expect(JSON.stringify(store.all())).not.toContain(token);
  });

  it('builds the confirmation URL from the configured site URL', async () => {
    const { handle, gateway } = setup({ siteUrl: 'https://other.example' });

    await handle(postSubscriptions(validBody()));

    const message = gateway.sent[0];
    if (message === undefined) throw new Error('expected one confirmation email');
    const url = new URL(message.confirmationUrl);
    expect(url.origin).toBe('https://other.example');
    expect(url.pathname).toBe('/api/subscriptions/confirm');
    expect(url.searchParams.get('token')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('falls back to the default site URL when none is configured', async () => {
    const store = new InMemorySubscriptionStore();
    const gateway = new RecordingEmailGateway();
    const handle = createSubscriptionHandler({
      store,
      gateway,
      now: () => new Date(START),
    });

    await handle(postSubscriptions(validBody()));

    const message = gateway.sent[0];
    if (message === undefined) throw new Error('expected one confirmation email');
    expect(message.confirmationUrl.startsWith('https://leakfolio.org/')).toBe(true);
  });

  it('applies schema defaults for omitted fields', async () => {
    const { handle, store, gateway } = setup();

    const response = await handle(
      postSubscriptions(JSON.stringify({ email: 'user@example.com' })),
    );

    expect(response.status).toBe(202);
    const record = store.all()[0];
    if (record === undefined) throw new Error('expected one pending record');
    expect(record.service_ids).toEqual([]);
    expect(record.category_ids).toEqual([]);
    expect(record.locale).toBe('en');
    const message = gateway.sent[0];
    if (message === undefined) throw new Error('expected one confirmation email');
    expect(message.locale).toBe('en');
  });

  it('honours a custom token TTL', async () => {
    const { handle, store } = setup({ tokenTtlSeconds: 60 });

    await handle(postSubscriptions(validBody()));

    const record = store.all()[0];
    if (record === undefined) throw new Error('expected one pending record');
    expect(Date.parse(record.expires_at) - Date.parse(record.created_at)).toBe(60_000);
  });

  it('rejects malformed JSON with 400', async () => {
    const { handle, store, gateway } = setup();

    const response = await handle(postSubscriptions('this is not json {'));

    expect(response.status).toBe(400);
    expect(await responseJson(response)).toEqual({ status: 'invalid_request' });
    expect(store.size).toBe(0);
    expect(gateway.sent).toHaveLength(0);
  });

  it.each([
    ['a missing email', { email: undefined }],
    ['an invalid email', { email: 'not-an-email' }],
    ['an empty domain label', { email: 'a@b..com' }],
    ['a leading-dot local part', { email: '.a@example.com' }],
    ['a trailing-dot local part', { email: 'a.@example.com' }],
    ['a hyphenated domain boundary', { email: 'a@-example.com' }],
    ['an over-long email', { email: `${'a'.repeat(250)}@example.com` }],
    ['an unknown extra key', { email: 'user@example.com', newsletter: true }],
    ['an invalid locale', { locale: 'xx' }],
    ['an invalid category', { category_ids: ['unknown-category'] }],
    ['an invalid service id slug', { service_ids: ['Bad Slug!'] }],
    ['a non-array service_ids', { service_ids: 'acme-corp' }],
  ])('rejects %s with 400', async (_label, overrides) => {
    const { handle, store, gateway } = setup();

    const response = await handle(postSubscriptions(validBody(overrides)));

    expect(response.status).toBe(400);
    expect(await responseJson(response)).toEqual({ status: 'invalid_request' });
    expect(store.size).toBe(0);
    expect(gateway.sent).toHaveLength(0);
  });

  it('rejects a non-JSON content type with 415', async () => {
    const { handle, store, gateway } = setup();

    const response = await handle(
      postSubscriptions(validBody(), { 'content-type': 'text/plain' }),
    );

    expect(response.status).toBe(415);
    expect(await responseJson(response)).toEqual({ status: 'invalid_request' });
    expect(store.size).toBe(0);
    expect(gateway.sent).toHaveLength(0);
  });

  it('rejects a request with no content type with 415', async () => {
    const { handle, store, gateway } = setup();
    // A byte body keeps undici from auto-filling a content-type header.
    const request = new Request(`${SITE_URL}/api/subscriptions`, {
      method: 'POST',
      body: new TextEncoder().encode(validBody()),
    });
    expect(request.headers.get('content-type')).toBeNull();

    const response = await handle(request);

    expect(response.status).toBe(415);
    expect(await responseJson(response)).toEqual({ status: 'invalid_request' });
    expect(store.size).toBe(0);
    expect(gateway.sent).toHaveLength(0);
  });

  it('rejects an oversized request with 413', async () => {
    const { handle, store, gateway } = setup();

    const response = await handle(
      postSubscriptions(validBody(), {
        'content-type': 'application/json',
        'content-length': '8193',
      }),
    );

    expect(response.status).toBe(413);
    expect(await responseJson(response)).toEqual({ status: 'invalid_request' });
    expect(store.size).toBe(0);
    expect(gateway.sent).toHaveLength(0);
  });

  it('accepts a request at the 8192-byte content-length boundary', async () => {
    const { handle } = setup();

    const response = await handle(
      postSubscriptions(validBody(), {
        'content-type': 'application/json',
        'content-length': '8192',
      }),
    );

    expect(response.status).toBe(202);
  });

  it('returns 500 when the store fails to save the pending subscription', async () => {
    const { handle, store, gateway } = setup();
    store.failNextSave(new Error('store unavailable'));

    const response = await handle(postSubscriptions(validBody()));

    expect(response.status).toBe(500);
    expect(await responseJson(response)).toEqual({ status: 'error' });
    expect(gateway.sent).toHaveLength(0);
  });

  it('returns 500 when the gateway fails to send the confirmation', async () => {
    const { handle, gateway } = setup();
    gateway.failNextSend(new Error('mail provider down'));

    const response = await handle(postSubscriptions(validBody()));

    expect(response.status).toBe(500);
    expect(await responseJson(response)).toEqual({ status: 'error' });
    expect(gateway.sent).toHaveLength(0);
  });
});

describe('GET and POST /api/subscriptions/confirm', () => {
  async function subscribeAndExtract(
    ctx: ReturnType<typeof setup>,
  ): Promise<{ record: PendingSubscription; token: string; confirmationUrl: string }> {
    const response = await ctx.handle(postSubscriptions(validBody()));
    expect(response.status).toBe(202);
    const record = ctx.store.all()[0];
    const message = ctx.gateway.sent[0];
    if (record === undefined || message === undefined) {
      throw new Error('expected a stored record and a sent confirmation');
    }
    return {
      record,
      token: tokenFromConfirmationUrl(message.confirmationUrl),
      confirmationUrl: message.confirmationUrl,
    };
  }

  it('confirms a valid token with 200 and consumes it', async () => {
    const ctx = setup();
    const { record, token, confirmationUrl } = await subscribeAndExtract(ctx);

    const preview = await ctx.handle(new Request(confirmationUrl));
    expect(preview.status).toBe(200);
    expect(await responseJson(preview)).toEqual({ status: 'confirmation_required' });
    expect(ctx.store.consumedTokenHashes).toHaveLength(0);
    expect(ctx.store.confirmedSize).toBe(0);
    expect(ctx.store.size).toBe(1);

    const response = await ctx.handle(confirmUrlRequest(confirmationUrl));

    expect(response.status).toBe(200);
    expect(await responseJson(response)).toEqual({ status: 'confirmed' });
    expect(ctx.store.consumedTokenHashes).toEqual([await sha256Hex(token)]);
    expect(ctx.store.size).toBe(0);
    expect(ctx.store.confirmedSize).toBe(1);
    expect(record.token_hash).toBe(await sha256Hex(token));
  });

  it('rejects a missing token with 400 without touching the store', async () => {
    const ctx = setup();

    const response = await ctx.handle(confirmRequest(null));

    expect(response.status).toBe(400);
    expect(await responseJson(response)).toEqual({ status: 'invalid_token' });
    expect(ctx.store.consumedTokenHashes).toHaveLength(0);
  });

  it('rejects an unknown token with 400', async () => {
    const ctx = setup();
    await subscribeAndExtract(ctx);

    const response = await ctx.handle(confirmRequest('0'.repeat(64)));

    expect(response.status).toBe(400);
    expect(await responseJson(response)).toEqual({ status: 'invalid_token' });
  });

  it('rejects an expired token with 400 and consumes it', async () => {
    const ctx = setup({ tokenTtlSeconds: 60 });
    const { token, confirmationUrl } = await subscribeAndExtract(ctx);
    ctx.advanceTime(61_000);

    const response = await ctx.handle(confirmUrlRequest(confirmationUrl));

    expect(response.status).toBe(400);
    expect(await responseJson(response)).toEqual({ status: 'invalid_token' });
    expect(ctx.store.consumedTokenHashes).toEqual([await sha256Hex(token)]);
    expect(ctx.store.size).toBe(0);
  });

  it('rejects a token at its exact expiry instant', async () => {
    const ctx = setup({ tokenTtlSeconds: 60 });
    const { confirmationUrl } = await subscribeAndExtract(ctx);
    ctx.advanceTime(60_000);

    const response = await ctx.handle(confirmUrlRequest(confirmationUrl));

    expect(response.status).toBe(400);
    expect(await responseJson(response)).toEqual({ status: 'invalid_token' });
  });

  it('accepts a token just before its expiry instant', async () => {
    const ctx = setup({ tokenTtlSeconds: 60 });
    const { confirmationUrl } = await subscribeAndExtract(ctx);
    ctx.advanceTime(59_999);

    const response = await ctx.handle(confirmUrlRequest(confirmationUrl));

    expect(response.status).toBe(200);
    expect(await responseJson(response)).toEqual({ status: 'confirmed' });
  });

  it('rejects a replayed token with 400', async () => {
    const ctx = setup();
    const { confirmationUrl } = await subscribeAndExtract(ctx);

    const first = await ctx.handle(confirmUrlRequest(confirmationUrl));
    expect(first.status).toBe(200);
    const replay = await ctx.handle(confirmUrlRequest(confirmationUrl));

    expect(replay.status).toBe(400);
    expect(await responseJson(replay)).toEqual({ status: 'invalid_token' });
    expect(ctx.store.consumedTokenHashes).toHaveLength(2);
  });

  it('returns 500 when the store fails during token consumption', async () => {
    const ctx = setup();
    const { token } = await subscribeAndExtract(ctx);
    ctx.store.failNextConsume(new Error('store unavailable'));

    const response = await ctx.handle(confirmRequest(token));

    expect(response.status).toBe(500);
    expect(await responseJson(response)).toEqual({ status: 'error' });
  });
});

describe('subscription abuse controls and localization', () => {
  it('normalizes email addresses, deduplicates preferences, and hashes both tokens', async () => {
    const ctx = setup();
    const response = await ctx.handle(postSubscriptions(validBody({
      email: 'User@Example.COM',
      service_ids: ['acme-corp', 'acme-corp'],
      category_ids: ['software', 'software'],
    })));

    expect(response.status).toBe(202);
    const record = ctx.store.all()[0];
    const message = ctx.gateway.sent[0];
    if (!record || !message) throw new Error('expected a record and message');
    expect(record.email).toBe('user@example.com');
    expect(record.service_ids).toEqual(['acme-corp']);
    expect(record.category_ids).toEqual(['software']);
    expect(new URL(message.confirmationUrl).searchParams.get('locale')).toBe('de');
    expect(new URL(message.unsubscribeUrl).searchParams.get('locale')).toBe('de');
    const unsubscribeToken = tokenFromConfirmationUrl(message.unsubscribeUrl);
    expect(record.unsubscribe_token_hash).toBe(await sha256Hex(unsubscribeToken));
    expect(JSON.stringify(ctx.store.all())).not.toContain(unsubscribeToken);
  });

  it('rejects an oversized streamed body even without a declared content length', async () => {
    const ctx = setup();
    const request = new Request(`${SITE_URL}/api/subscriptions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: new TextEncoder().encode(' '.repeat(8193)),
    });
    request.headers.delete('content-length');

    const response = await ctx.handle(request);

    expect(response.status).toBe(413);
    expect(ctx.store.size).toBe(0);
    expect(ctx.gateway.sent).toHaveLength(0);
  });

  it('rejects a malformed confirmation token before calling the store', async () => {
    const ctx = setup();

    const response = await ctx.handle(confirmRequest('not-a-token'));

    expect(response.status).toBe(400);
    expect(ctx.store.consumedTokenHashes).toHaveLength(0);
  });

  it('renders a localized HTML confirmation result for browsers', async () => {
    const ctx = setup();
    const subscribe = await ctx.handle(postSubscriptions(validBody()));
    expect(subscribe.status).toBe(202);
    const message = ctx.gateway.sent[0];
    if (!message) throw new Error('expected a confirmation message');

    const preview = await ctx.handle(new Request(message.confirmationUrl, {
      headers: { accept: 'text/html' },
    }));
    const previewHtml = await preview.text();

    expect(preview.status).toBe(200);
    expect(preview.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(preview.headers.get('referrer-policy')).toBe('no-referrer');
    expect(previewHtml).toContain('<html lang="de">');
    expect(previewHtml).toContain(de.subscription_result.confirm_title);
    expect(previewHtml).toContain(de.subscription_result.confirm_body);
    expect(previewHtml).toContain(de.subscription_result.confirm_button);
    expect(ctx.store.confirmedSize).toBe(0);

    const response = await ctx.handle(new Request(message.confirmationUrl, {
      method: 'POST',
      headers: {
        accept: 'text/html',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'confirm=1',
    }));
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain(de.subscription_result.confirmed_title);
    expect(html).toContain(de.subscription_result.confirmed_body);
    expect(ctx.store.confirmedSize).toBe(1);
  });

  it('requires confirmation for browser unsubscribe and supports one-click POST deletion', async () => {
    const ctx = setup();
    await ctx.handle(postSubscriptions(validBody()));
    const message = ctx.gateway.sent[0];
    if (!message) throw new Error('expected a confirmation message');
    await ctx.handle(confirmUrlRequest(message.confirmationUrl));
    expect(ctx.store.confirmedSize).toBe(1);

    const preview = await ctx.handle(new Request(message.unsubscribeUrl));
    expect(await responseJson(preview)).toEqual({ status: 'confirmation_required' });
    expect(ctx.store.confirmedSize).toBe(1);

    const invalid = await ctx.handle(new Request(message.unsubscribeUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'confirm=0',
    }));
    expect(invalid.status).toBe(400);
    expect(ctx.store.confirmedSize).toBe(1);

    const removed = await ctx.handle(new Request(message.unsubscribeUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    }));
    expect(removed.status).toBe(200);
    expect(await responseJson(removed)).toEqual({ status: 'unsubscribed' });
    expect(ctx.store.confirmedSize).toBe(0);

    const replay = await ctx.handle(new Request(message.unsubscribeUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    }));
    expect(replay.status).toBe(200);
    expect(await responseJson(replay)).toEqual({ status: 'unsubscribed' });
  });

  it('rate limits subscriptions by client', async () => {
    const rateLimiter = new InMemoryRateLimiter(rateLimitConfig(1, 3));
    const ctx = setup({ rateLimiter });

    const first = await ctx.handle(postSubscriptions(validBody()));
    const second = await ctx.handle(postSubscriptions(validBody({ email: 'other@example.com' })));

    expect(first.status).toBe(202);
    expect(second.status).toBe(429);
    expect(await responseJson(second)).toEqual({ status: 'rate_limited' });
    expect(Number(second.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(ctx.gateway.sent).toHaveLength(1);
  });

  it('rate limits repeated requests for the same email independently of other addresses', async () => {
    const rateLimiter = new InMemoryRateLimiter(rateLimitConfig(5, 1));
    const ctx = setup({ rateLimiter });

    expect((await ctx.handle(postSubscriptions(validBody()))).status).toBe(202);
    expect((await ctx.handle(postSubscriptions(validBody()))).status).toBe(429);
    expect((await ctx.handle(postSubscriptions(validBody({ email: 'other@example.com' })))).status).toBe(202);
  });

  it('does not consume the client quota for malformed requests', async () => {
    const rateLimiter = new InMemoryRateLimiter(rateLimitConfig(1, 3));
    const ctx = setup({ rateLimiter });

    expect((await ctx.handle(postSubscriptions('not json'))).status).toBe(400);
    expect((await ctx.handle(postSubscriptions(validBody()))).status).toBe(202);
    expect((await ctx.handle(postSubscriptions(validBody({ email: 'other@example.com' })))).status).toBe(429);
  });

  it('fails closed when the rate limiter is unavailable', async () => {
    const rateLimiter = new InMemoryRateLimiter();
    rateLimiter.failNextCheck(new Error('rate limit store unavailable'));
    const ctx = setup({ rateLimiter });

    const response = await ctx.handle(postSubscriptions(validBody()));

    expect(response.status).toBe(500);
    expect(ctx.store.size).toBe(0);
    expect(ctx.gateway.sent).toHaveLength(0);
  });

  it('fails closed when the trusted client IP header is missing', async () => {
    const ctx = setup({ rateLimiter: new InMemoryRateLimiter() });
    const request = new Request('https://leakfolio.org/api/subscriptions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: validBody(),
    });

    const response = await ctx.handle(request);

    expect(response.status).toBe(500);
    expect(ctx.store.size).toBe(0);
    expect(ctx.gateway.sent).toHaveLength(0);
  });

  it('validates an unsubscribe token before requiring a client IP', async () => {
    const ctx = setup({ rateLimiter: new InMemoryRateLimiter() });

    const response = await ctx.handle(
      new Request('https://leakfolio.org/api/subscriptions/unsubscribe?token=malformed'),
    );

    expect(response.status).toBe(400);
    expect(ctx.store.size).toBe(0);
    expect(ctx.gateway.sent).toHaveLength(0);
  });
});

describe('unknown routes and methods', () => {
  it.each([
    ['GET', '/api/subscriptions'],
    ['PUT', '/api/subscriptions'],
    ['PUT', '/api/subscriptions/confirm'],
    ['GET', '/api/unknown'],
    ['GET', '/'],
  ])('returns 404 for %s %s', async (method, path) => {
    const { handle, store, gateway } = setup();

    const response = await handle(
      new Request(`${SITE_URL}${path}`, { method }),
    );

    expect(response.status).toBe(404);
    expect(await responseJson(response)).toEqual({ status: 'not_found' });
    expect(store.size).toBe(0);
    expect(gateway.sent).toHaveLength(0);
  });
});

describe('InMemorySubscriptionStore test double', () => {
  const record = {
    id: '123e4567-e89b-42d3-a456-426614174000',
    email: 'user@example.com',
    service_ids: [],
    category_ids: [],
    locale: 'en',
    token_hash: 'a'.repeat(64),
    unsubscribe_token_hash: 'c'.repeat(64),
    created_at: START.toISOString(),
    expires_at: new Date(START.getTime() + 60_000).toISOString(),
  } satisfies PendingSubscription;

  it('consumes a token atomically so a replay returns null', async () => {
    const store = new InMemorySubscriptionStore();
    await store.savePending(record);

    const first = await store.confirmToken(record.token_hash, START);
    const second = await store.confirmToken(record.token_hash, START);

    expect(first?.id).toBe(record.id);
    expect(second).toBeNull();
    expect(store.size).toBe(0);
  });

  it('returns null for an expired token and still consumes it', async () => {
    const store = new InMemorySubscriptionStore();
    await store.savePending(record);
    const afterExpiry = new Date(START.getTime() + 61_000);

    const expired = await store.confirmToken(record.token_hash, afterExpiry);
    const replay = await store.confirmToken(record.token_hash, START);

    expect(expired).toBeNull();
    expect(replay).toBeNull();
    expect(store.size).toBe(0);
  });

  it('returns null for an unknown token hash', async () => {
    const store = new InMemorySubscriptionStore();

    await expect(store.confirmToken('b'.repeat(64), START)).resolves.toBeNull();
  });
});

describe('default worker export (workers/email/index.ts)', () => {
  it('responds 503 not_configured', async () => {
    const response = await worker.fetch();

    expect(response.status).toBe(503);
    expect(await responseJson(response)).toEqual({ status: 'not_configured' });
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('does not enable delivery when flags are set without the required storage configuration', async () => {
    const response = await worker.fetch(new Request(`${SITE_URL}/api/subscriptions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: validBody(),
    }), {
      SUBSCRIPTIONS_ENABLED: 'true',
      EMAIL_SEND_ENABLED: 'true',
      SUBSCRIPTION_ENCRYPTION_KEY: 'a'.repeat(64),
      SUBSCRIPTION_INDEX_KEY: 'b'.repeat(64),
    });

    expect(response.status).toBe(503);
    expect(await responseJson(response)).toEqual({ status: 'not_configured' });
  });

  it('does nothing for a scheduled run without configuration', async () => {
    await expect(worker.scheduled({ scheduledTime: START.getTime() })).resolves.toBeUndefined();
  });
});
