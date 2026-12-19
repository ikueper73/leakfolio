import type {
  ConfirmedSubscription,
  EmailGateway,
  PendingSubscription,
  RateLimitAction,
  RateLimiter,
  RateLimitResult,
  RetentionResult,
  SubscriptionStore,
} from '../../workers/email/handler';

export type ConfirmationMessage = Parameters<EmailGateway['sendConfirmation']>[0];

export class RecordingEmailGateway implements EmailGateway {
  readonly sent: ConfirmationMessage[] = [];
  private failure: Error | null = null;

  failNextSend(error: Error): void {
    this.failure = error;
  }

  async sendConfirmation(message: ConfirmationMessage): Promise<void> {
    if (this.failure !== null) {
      const error = this.failure;
      this.failure = null;
      throw error;
    }
    this.sent.push(message);
  }
}

export class InMemorySubscriptionStore implements SubscriptionStore {
  private readonly pendingById = new Map<string, PendingSubscription>();
  private readonly pendingByTokenHash = new Map<string, PendingSubscription>();
  private readonly confirmedById = new Map<string, ConfirmedSubscription>();
  private saveFailure: Error | null = null;
  private consumeFailure: Error | null = null;
  readonly consumedTokenHashes: string[] = [];

  failNextSave(error: Error): void {
    this.saveFailure = error;
  }

  failNextConsume(error: Error): void {
    this.consumeFailure = error;
  }

  get size(): number {
    return this.pendingById.size;
  }

  get confirmedSize(): number {
    return this.confirmedById.size;
  }

  all(): PendingSubscription[] {
    return [...this.pendingById.values()];
  }

  allConfirmed(): ConfirmedSubscription[] {
    return [...this.confirmedById.values()];
  }

  async savePending(record: PendingSubscription): Promise<void> {
    if (this.saveFailure !== null) {
      const error = this.saveFailure;
      this.saveFailure = null;
      throw error;
    }
    for (const existing of this.pendingById.values()) {
      if (existing.email === record.email) this.deletePending(existing);
    }
    this.pendingById.set(record.id, record);
    this.pendingByTokenHash.set(record.token_hash, record);
  }

  async confirmToken(tokenHash: string, now: Date): Promise<ConfirmedSubscription | null> {
    if (this.consumeFailure !== null) {
      const error = this.consumeFailure;
      this.consumeFailure = null;
      throw error;
    }
    this.consumedTokenHashes.push(tokenHash);
    const pending = this.pendingByTokenHash.get(tokenHash);
    if (!pending) return null;
    this.deletePending(pending);
    if (Date.parse(pending.expires_at) <= now.getTime()) return null;

    for (const existing of this.confirmedById.values()) {
      if (existing.email === pending.email) this.confirmedById.delete(existing.id);
    }
    const confirmed: ConfirmedSubscription = {
      id: pending.id,
      email: pending.email,
      service_ids: pending.service_ids,
      category_ids: pending.category_ids,
      locale: pending.locale,
      unsubscribe_token_hash: pending.unsubscribe_token_hash,
      created_at: pending.created_at,
      confirmed_at: now.toISOString(),
      last_activity_at: now.toISOString(),
    };
    this.confirmedById.set(confirmed.id, confirmed);
    return confirmed;
  }

  async deleteByUnsubscribeToken(tokenHash: string): Promise<boolean> {
    let deleted = false;
    for (const pending of this.pendingById.values()) {
      if (pending.unsubscribe_token_hash === tokenHash) {
        this.deletePending(pending);
        deleted = true;
      }
    }
    for (const confirmed of this.confirmedById.values()) {
      if (confirmed.unsubscribe_token_hash === tokenHash) {
        this.confirmedById.delete(confirmed.id);
        deleted = true;
      }
    }
    return deleted;
  }

  async listConfirmed(): Promise<ConfirmedSubscription[]> {
    return this.allConfirmed();
  }

  async markActive(ids: string[], now: Date): Promise<number> {
    let changed = 0;
    for (const id of new Set(ids)) {
      const record = this.confirmedById.get(id);
      if (record) {
        record.last_activity_at = now.toISOString();
        changed += 1;
      }
    }
    return changed;
  }

  async deleteInactive(cutoff: Date, now: Date): Promise<RetentionResult> {
    let subscriptions = 0;
    let pending = 0;
    for (const record of this.confirmedById.values()) {
      if (Date.parse(record.last_activity_at) <= cutoff.getTime()) {
        this.confirmedById.delete(record.id);
        subscriptions += 1;
      }
    }
    for (const record of this.pendingById.values()) {
      if (Date.parse(record.expires_at) <= now.getTime()) {
        this.deletePending(record);
        pending += 1;
      }
    }
    return { subscriptions, pending, rateLimits: 0 };
  }

  private deletePending(record: PendingSubscription): void {
    this.pendingById.delete(record.id);
    this.pendingByTokenHash.delete(record.token_hash);
  }
}

const defaultLimits: Record<RateLimitAction, { limit: number; windowSeconds: number }> = {
  subscribe: { limit: 5, windowSeconds: 900 },
  'subscribe-email': { limit: 3, windowSeconds: 3600 },
  confirm: { limit: 30, windowSeconds: 900 },
  unsubscribe: { limit: 30, windowSeconds: 900 },
};

export class InMemoryRateLimiter implements RateLimiter {
  private readonly counts = new Map<string, { windowStart: number; count: number }>();
  private failure: Error | null = null;

  constructor(
    private readonly limits: Record<RateLimitAction, { limit: number; windowSeconds: number }> = defaultLimits,
  ) {}

  failNextCheck(error: Error): void {
    this.failure = error;
  }

  async check(
    request: Request,
    action: RateLimitAction,
    now: Date,
    email?: string,
  ): Promise<RateLimitResult> {
    if (this.failure) {
      const error = this.failure;
      this.failure = null;
      throw error;
    }
    const configuration = this.limits[action];
    const identity = action === 'subscribe-email'
      ? email
      : request.headers.get('cf-connecting-ip')?.trim();
    if (!identity) throw new Error('A trusted rate-limit identity is required');
    const key = `${action}:${identity}`;
    const windowMs = configuration.windowSeconds * 1000;
    const windowStart = Math.floor(now.getTime() / windowMs) * windowMs;
    const current = this.counts.get(key);
    const count = current?.windowStart === windowStart ? current.count + 1 : 1;
    this.counts.set(key, { windowStart, count });
    return {
      allowed: count <= configuration.limit,
      retryAfter: Math.max(1, Math.ceil((windowStart + windowMs - now.getTime()) / 1000)),
    };
  }
}
