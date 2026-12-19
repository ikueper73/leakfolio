import {
  subscriptionRequestSchema,
  type ConfirmedSubscription,
  type PendingSubscription,
  type RateLimitAction,
  type RateLimitResult,
  type RateLimiter,
  type RetentionResult,
  type SubscriptionRequest,
  type SubscriptionStore,
} from './handler';

export interface D1Result<T = unknown> {
  results?: T[];
  meta?: { changes?: number };
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<D1Result[]>;
}

export interface SubscriptionKeys {
  encryptionKey: Uint8Array;
  indexKey: Uint8Array;
}

interface SubscriptionRow {
  id: string;
  payload: string;
  unsubscribe_token_hash: string;
  created_at: string;
  confirmed_at: string;
  last_activity_at: string;
}

const payloadContext = new TextEncoder().encode('leakfolio/subscription/v1');

function arrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function parseSecretKey(value: string | undefined): Uint8Array {
  if (!value || !/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error('Expected a 32-byte key encoded as 64 hexadecimal characters');
  }
  return new Uint8Array(value.match(/.{2}/g)!.map((byte) => Number.parseInt(byte, 16)));
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/');
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', arrayBuffer(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function importHmacKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    arrayBuffer(raw),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function blindIndex(value: string, rawKey: Uint8Array): Promise<string> {
  const key = await importHmacKey(rawKey);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return hex(new Uint8Array(signature));
}

export async function encryptSubscription(
  subscription: SubscriptionRequest,
  rawKey: Uint8Array,
): Promise<string> {
  const key = await importAesKey(rawKey);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(subscription));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: arrayBuffer(nonce), additionalData: payloadContext, tagLength: 128 },
    key,
    plaintext,
  );
  const payload = new Uint8Array(nonce.byteLength + ciphertext.byteLength);
  payload.set(nonce);
  payload.set(new Uint8Array(ciphertext), nonce.byteLength);
  return encodeBase64Url(payload);
}

export async function decryptSubscription(
  payload: string,
  rawKey: Uint8Array,
): Promise<SubscriptionRequest> {
  const bytes = decodeBase64Url(payload);
  if (bytes.byteLength <= 28) throw new Error('Invalid encrypted subscription payload');
  const key = await importAesKey(rawKey);
  const plaintext = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: arrayBuffer(bytes.slice(0, 12)),
      additionalData: payloadContext,
      tagLength: 128,
    },
    key,
    arrayBuffer(bytes.slice(12)),
  );
  return subscriptionRequestSchema.parse(JSON.parse(new TextDecoder().decode(plaintext)));
}

function changes(result: D1Result | undefined): number {
  return result?.meta?.changes ?? 0;
}

function confirmedFromRow(row: SubscriptionRow, subscription: SubscriptionRequest): ConfirmedSubscription {
  return {
    ...subscription,
    id: row.id,
    unsubscribe_token_hash: row.unsubscribe_token_hash,
    created_at: row.created_at,
    confirmed_at: row.confirmed_at,
    last_activity_at: row.last_activity_at,
  };
}

export class D1SubscriptionStore implements SubscriptionStore {
  constructor(
    private readonly db: D1DatabaseLike,
    private readonly keys: SubscriptionKeys,
  ) {}

  async savePending(record: PendingSubscription): Promise<void> {
    const subscription: SubscriptionRequest = {
      email: record.email,
      service_ids: record.service_ids,
      category_ids: record.category_ids,
      locale: record.locale,
    };
    const [emailIndex, payload] = await Promise.all([
      blindIndex(`subscription-email:${record.email}`, this.keys.indexKey),
      encryptSubscription(subscription, this.keys.encryptionKey),
    ]);
    await this.db.prepare(`
      INSERT INTO pending_subscriptions (
        id, email_index, payload, token_hash, unsubscribe_token_hash, created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(email_index) DO UPDATE SET
        id = excluded.id,
        payload = excluded.payload,
        token_hash = excluded.token_hash,
        unsubscribe_token_hash = excluded.unsubscribe_token_hash,
        created_at = excluded.created_at,
        expires_at = excluded.expires_at
    `).bind(
      record.id,
      emailIndex,
      payload,
      record.token_hash,
      record.unsubscribe_token_hash,
      record.created_at,
      record.expires_at,
    ).run();
  }

  async confirmToken(tokenHash: string, now: Date): Promise<ConfirmedSubscription | null> {
    const timestamp = now.toISOString();
    const statements = [
      this.db.prepare(
        'DELETE FROM pending_subscriptions WHERE token_hash = ? AND expires_at <= ?',
      ).bind(tokenHash, timestamp),
      this.db.prepare(`
        INSERT INTO subscriptions (
          id, email_index, payload, unsubscribe_token_hash,
          created_at, confirmed_at, last_activity_at
        )
        SELECT
          id, email_index, payload, unsubscribe_token_hash, created_at, ?, ?
        FROM pending_subscriptions
        WHERE token_hash = ? AND expires_at > ?
        ON CONFLICT(email_index) DO UPDATE SET
          payload = excluded.payload,
          unsubscribe_token_hash = excluded.unsubscribe_token_hash,
          created_at = excluded.created_at,
          confirmed_at = excluded.confirmed_at,
          last_activity_at = excluded.last_activity_at
        RETURNING
          id, payload, unsubscribe_token_hash, created_at, confirmed_at, last_activity_at
      `).bind(timestamp, timestamp, tokenHash, timestamp),
      this.db.prepare('DELETE FROM pending_subscriptions WHERE token_hash = ?').bind(tokenHash),
    ];
    const results = await this.db.batch(statements);
    const row = results[1]?.results?.[0] as SubscriptionRow | undefined;
    if (!row) return null;
    const subscription = await decryptSubscription(row.payload, this.keys.encryptionKey);
    return confirmedFromRow(row, subscription);
  }

  async deleteByUnsubscribeToken(tokenHash: string): Promise<boolean> {
    const results = await this.db.batch([
      this.db.prepare('DELETE FROM pending_subscriptions WHERE unsubscribe_token_hash = ?').bind(tokenHash),
      this.db.prepare('DELETE FROM subscriptions WHERE unsubscribe_token_hash = ?').bind(tokenHash),
    ]);
    return changes(results[0]) + changes(results[1]) > 0;
  }

  async listConfirmed(): Promise<ConfirmedSubscription[]> {
    const result = await this.db.prepare(`
      SELECT id, payload, unsubscribe_token_hash, created_at, confirmed_at, last_activity_at
      FROM subscriptions ORDER BY created_at
    `).all<SubscriptionRow>();
    return Promise.all((result.results ?? []).map(async (row) => confirmedFromRow(
      row,
      await decryptSubscription(row.payload, this.keys.encryptionKey),
    )));
  }

  async markActive(ids: string[], now: Date): Promise<number> {
    const uniqueIds = [...new Set(ids)].slice(0, 100);
    if (uniqueIds.length === 0) return 0;
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const result = await this.db.prepare(
      `UPDATE subscriptions SET last_activity_at = ? WHERE id IN (${placeholders})`,
    ).bind(now.toISOString(), ...uniqueIds).run();
    return changes(result);
  }

  async deleteInactive(cutoff: Date, now: Date): Promise<RetentionResult> {
    const results = await this.db.batch([
      this.db.prepare('DELETE FROM subscriptions WHERE last_activity_at <= ?').bind(cutoff.toISOString()),
      this.db.prepare('DELETE FROM pending_subscriptions WHERE expires_at <= ?').bind(now.toISOString()),
      this.db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now.getTime() - 172_800_000),
    ]);
    return {
      subscriptions: changes(results[0]),
      pending: changes(results[1]),
      rateLimits: changes(results[2]),
    };
  }
}

const rateLimits: Record<RateLimitAction, { limit: number; windowSeconds: number }> = {
  subscribe: { limit: 5, windowSeconds: 900 },
  'subscribe-email': { limit: 3, windowSeconds: 3600 },
  confirm: { limit: 30, windowSeconds: 900 },
  unsubscribe: { limit: 30, windowSeconds: 900 },
};

export class D1RateLimiter implements RateLimiter {
  constructor(
    private readonly db: D1DatabaseLike,
    private readonly indexKey: Uint8Array,
  ) {}

  async check(
    request: Request,
    action: RateLimitAction,
    now: Date,
    email?: string,
  ): Promise<RateLimitResult> {
    const configuration = rateLimits[action];
    const identity = action === 'subscribe-email'
      ? email
      : request.headers.get('cf-connecting-ip')?.trim();
    if (!identity) throw new Error('A trusted rate-limit identity is required');

    const key = await blindIndex(`rate-limit:${action}:${identity}`, this.indexKey);
    const windowMs = configuration.windowSeconds * 1000;
    const windowStart = Math.floor(now.getTime() / windowMs) * windowMs;
    const row = await this.db.prepare(`
      INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
      ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1
      RETURNING count
    `).bind(key, windowStart).first<{ count: number }>();
    const count = row?.count ?? configuration.limit + 1;
    return {
      allowed: count <= configuration.limit,
      retryAfter: Math.max(1, Math.ceil((windowStart + windowMs - now.getTime()) / 1000)),
    };
  }
}
