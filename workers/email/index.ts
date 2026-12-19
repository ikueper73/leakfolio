import { D1RateLimiter, D1SubscriptionStore, parseSecretKey, type D1DatabaseLike } from './cloudflare';
import { createSubscriptionHandler, jsonResponse } from './handler';
import { MailchannelsGateway } from './mailchannels';

export { createSubscriptionHandler, subscriptionRequestSchema } from './handler';
export type {
  ConfirmedSubscription,
  EmailGateway,
  PendingSubscription,
  RateLimiter,
  SubscriptionStore,
} from './handler';
export { D1RateLimiter, D1SubscriptionStore } from './cloudflare';
export { MailchannelsGateway } from './mailchannels';

export interface SubscriptionWorkerEnv {
  DB?: D1DatabaseLike;
  SUBSCRIPTION_ENCRYPTION_KEY?: string;
  SUBSCRIPTION_INDEX_KEY?: string;
  SUBSCRIPTIONS_ENABLED?: string;
  EMAIL_SEND_ENABLED?: string;
  SITE_URL?: string;
  MAIL_FROM?: string;
}

interface ScheduledEventLike {
  scheduledTime: number;
}

function storageConfigured(env: SubscriptionWorkerEnv | undefined): env is SubscriptionWorkerEnv & {
  DB: D1DatabaseLike;
  SUBSCRIPTION_ENCRYPTION_KEY: string;
  SUBSCRIPTION_INDEX_KEY: string;
} {
  return env?.DB !== undefined
    && env.SUBSCRIPTION_ENCRYPTION_KEY !== undefined
    && env.SUBSCRIPTION_INDEX_KEY !== undefined;
}

function createStore(env: SubscriptionWorkerEnv & {
  DB: D1DatabaseLike;
  SUBSCRIPTION_ENCRYPTION_KEY: string;
  SUBSCRIPTION_INDEX_KEY: string;
}): D1SubscriptionStore {
  return new D1SubscriptionStore(env.DB, {
    encryptionKey: parseSecretKey(env.SUBSCRIPTION_ENCRYPTION_KEY),
    indexKey: parseSecretKey(env.SUBSCRIPTION_INDEX_KEY),
  });
}

function notConfigured(): Response {
  return jsonResponse({ status: 'not_configured' }, 503);
}

export default {
  async fetch(request?: Request, env?: SubscriptionWorkerEnv): Promise<Response> {
    if (!request || !storageConfigured(env)) return notConfigured();
    const url = new URL(request.url);
    const isSubscribe = url.pathname === '/api/subscriptions' && request.method === 'POST';
    if (isSubscribe && (env.SUBSCRIPTIONS_ENABLED !== 'true' || env.EMAIL_SEND_ENABLED !== 'true')) {
      return notConfigured();
    }

    let handler: ReturnType<typeof createSubscriptionHandler>;
    try {
      const store = createStore(env);
      const indexKey = parseSecretKey(env.SUBSCRIPTION_INDEX_KEY);
      handler = createSubscriptionHandler({
        store,
        gateway: new MailchannelsGateway({
          senderEmail: env.MAIL_FROM ?? 'alerts@leakfolio.org',
          enabled: env.EMAIL_SEND_ENABLED === 'true',
        }),
        rateLimiter: new D1RateLimiter(env.DB, indexKey),
        siteUrl: new URL(env.SITE_URL ?? 'https://leakfolio.org'),
      });
    } catch {
      return notConfigured();
    }

    try {
      return await handler(request);
    } catch {
      return jsonResponse({ status: 'error' }, 500);
    }
  },

  async scheduled(event: ScheduledEventLike | undefined, env?: SubscriptionWorkerEnv): Promise<void> {
    if (!event || !storageConfigured(env)) return;
    const store = createStore(env);
    const now = new Date(event.scheduledTime);
    const cutoff = new Date(now.getTime() - 90 * 86_400_000);
    await store.deleteInactive(cutoff, now);
  },
};
