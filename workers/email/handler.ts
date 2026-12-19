import { z } from 'zod';
import { getTranslator, normalizeLocale } from '../../src/lib/i18n';
import { categories, locales, type Locale } from '../../src/lib/schema';

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const tokenPattern = /^[0-9a-f]{64}$/;

function plausibleEmail(email: string): boolean {
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || !domain || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return false;
  }
  const labels = domain.split('.');
  return labels.length >= 2
    && labels.every((label) => label.length > 0 && !label.startsWith('-') && !label.endsWith('-'))
    && labels[labels.length - 1]!.length >= 2;
}

export const subscriptionRequestSchema = z.object({
  email: z.string().trim().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)
    .refine(plausibleEmail)
    .transform((email) => email.toLowerCase()),
  service_ids: z.array(slug).max(100).default([])
    .transform((ids) => [...new Set(ids)]),
  category_ids: z.array(z.enum(categories)).max(categories.length).default([])
    .transform((ids) => [...new Set(ids)]),
  locale: z.enum(locales).default('en'),
}).strict();

export type SubscriptionRequest = z.infer<typeof subscriptionRequestSchema>;

export interface PendingSubscription extends SubscriptionRequest {
  id: string;
  token_hash: string;
  unsubscribe_token_hash: string;
  created_at: string;
  expires_at: string;
}

export interface ConfirmedSubscription extends SubscriptionRequest {
  id: string;
  unsubscribe_token_hash: string;
  created_at: string;
  confirmed_at: string;
  last_activity_at: string;
}

export interface RetentionResult {
  subscriptions: number;
  pending: number;
  rateLimits: number;
}

export interface SubscriptionStore {
  savePending(record: PendingSubscription): Promise<void>;
  confirmToken(tokenHash: string, now: Date): Promise<ConfirmedSubscription | null>;
  deleteByUnsubscribeToken(tokenHash: string): Promise<boolean>;
  listConfirmed(): Promise<ConfirmedSubscription[]>;
  markActive(ids: string[], now: Date): Promise<number>;
  deleteInactive(cutoff: Date, now: Date): Promise<RetentionResult>;
}

export interface EmailGateway {
  sendConfirmation(message: {
    email: string;
    locale: Locale;
    confirmationUrl: string;
    unsubscribeUrl: string;
  }): Promise<void>;
}

export type RateLimitAction = 'subscribe' | 'subscribe-email' | 'confirm' | 'unsubscribe';

export interface RateLimitResult {
  allowed: boolean;
  retryAfter: number;
}

export interface RateLimiter {
  check(
    request: Request,
    action: RateLimitAction,
    now: Date,
    email?: string,
  ): Promise<RateLimitResult>;
}

interface HandlerOptions {
  store: SubscriptionStore;
  gateway: EmailGateway;
  rateLimiter?: RateLimiter;
  siteUrl?: URL;
  now?: () => Date;
  tokenTtlSeconds?: number;
}

const responseHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

export function jsonResponse(
  body: Record<string, string>,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...responseHeaders,
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function readLimitedBody(request: Request, maximumBytes: number): Promise<Uint8Array | null> {
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) return null;
  if (!request.body) return new Uint8Array();

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maximumBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function escapeHtml(value: string): string {
  return value.replace(/[<>&"']/g, (character) => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}

type ResultKind = 'confirm' | 'confirmed' | 'invalid' | 'unsubscribe' | 'unsubscribed';

async function resultResponse(
  request: Request,
  url: URL,
  localeValue: string | undefined,
  kind: ResultKind,
  status: number,
  jsonStatus: string,
): Promise<Response> {
  if (!request.headers.get('accept')?.includes('text/html')) {
    return jsonResponse({ status: jsonStatus }, status);
  }

  const locale = normalizeLocale(localeValue);
  const translate = await getTranslator(locale);
  const title = translate(`subscription_result.${kind}_title`);
  const body = translate(`subscription_result.${kind}_body`);
  const overviewUrl = `/${locale}/`;
  const form = kind === 'confirm' || kind === 'unsubscribe'
    ? `<form method="post" action="${escapeHtml(`${url.pathname}${url.search}`)}"><input type="hidden" name="confirm" value="1"><button type="submit">${escapeHtml(translate(`subscription_result.${kind}_button`))}</button></form>`
    : '';
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(title)} — Leakfolio</title></head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(body)}</p>${form}<p><a href="${overviewUrl}">${escapeHtml(translate('subscription_result.back_overview'))}</a></p></main></body></html>`;

  return new Response(html, {
    status,
    headers: {
      ...responseHeaders,
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

export function createSubscriptionHandler(options: HandlerOptions) {
  const siteUrl = options.siteUrl ?? new URL('https://leakfolio.org');
  const now = options.now ?? (() => new Date());
  const tokenTtlSeconds = options.tokenTtlSeconds ?? 86_400;

  async function rateLimit(
    request: Request,
    action: RateLimitAction,
    email?: string,
  ): Promise<Response | null> {
    if (!options.rateLimiter) return null;
    try {
      const result = await options.rateLimiter.check(request, action, now(), email);
      if (result.allowed) return null;
      return jsonResponse(
        { status: 'rate_limited' },
        429,
        { 'Retry-After': String(Math.max(1, result.retryAfter)) },
      );
    } catch {
      return jsonResponse({ status: 'error' }, 500);
    }
  }

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/subscriptions' && request.method === 'POST') {
      if (!request.headers.get('content-type')?.includes('application/json')) {
        return jsonResponse({ status: 'invalid_request' }, 415);
      }

      const body = await readLimitedBody(request, 8192);
      if (!body) return jsonResponse({ status: 'invalid_request' }, 413);

      let input: unknown;
      try {
        input = JSON.parse(new TextDecoder().decode(body));
      } catch {
        return jsonResponse({ status: 'invalid_request' }, 400);
      }
      const parsed = subscriptionRequestSchema.safeParse(input);
      if (!parsed.success) return jsonResponse({ status: 'invalid_request' }, 400);

      const limited = await rateLimit(request, 'subscribe');
      if (limited) return limited;
      const emailLimited = await rateLimit(request, 'subscribe-email', parsed.data.email);
      if (emailLimited) return emailLimited;

      const current = now();
      const token = randomToken();
      const unsubscribeToken = randomToken();
      const record: PendingSubscription = {
        ...parsed.data,
        id: crypto.randomUUID(),
        token_hash: await hashToken(token),
        unsubscribe_token_hash: await hashToken(unsubscribeToken),
        created_at: current.toISOString(),
        expires_at: new Date(current.getTime() + tokenTtlSeconds * 1000).toISOString(),
      };
      const confirmationUrl = new URL('/api/subscriptions/confirm', siteUrl);
      confirmationUrl.searchParams.set('token', token);
      confirmationUrl.searchParams.set('locale', record.locale);
      const unsubscribeUrl = new URL('/api/subscriptions/unsubscribe', siteUrl);
      unsubscribeUrl.searchParams.set('token', unsubscribeToken);
      unsubscribeUrl.searchParams.set('locale', record.locale);

      try {
        await options.store.savePending(record);
        await options.gateway.sendConfirmation({
          email: record.email,
          locale: record.locale,
          confirmationUrl: confirmationUrl.toString(),
          unsubscribeUrl: unsubscribeUrl.toString(),
        });
      } catch {
        return jsonResponse({ status: 'error' }, 500);
      }
      return jsonResponse({ status: 'pending' }, 202);
    }

    if (url.pathname === '/api/subscriptions/confirm'
      && (request.method === 'GET' || request.method === 'POST')) {
      const token = url.searchParams.get('token');
      if (!token || !tokenPattern.test(token)) {
        return await resultResponse(request, url, url.searchParams.get('locale') ?? undefined, 'invalid', 400, 'invalid_token');
      }

      if (request.method === 'GET') {
        const limited = await rateLimit(request, 'confirm');
        if (limited) return limited;
        return await resultResponse(request, url, url.searchParams.get('locale') ?? undefined, 'confirm', 200, 'confirmation_required');
      }

      if (!request.headers.get('content-type')?.includes('application/x-www-form-urlencoded')) {
        return jsonResponse({ status: 'invalid_request' }, 415);
      }
      const body = await readLimitedBody(request, 1024);
      if (!body) return jsonResponse({ status: 'invalid_request' }, 413);
      const parameters = new URLSearchParams(new TextDecoder().decode(body));
      if (parameters.get('confirm') !== '1') {
        return jsonResponse({ status: 'invalid_request' }, 400);
      }

      const limited = await rateLimit(request, 'confirm');
      if (limited) return limited;
      try {
        const record = await options.store.confirmToken(await hashToken(token), now());
        return record
          ? await resultResponse(request, url, record.locale, 'confirmed', 200, 'confirmed')
          : await resultResponse(request, url, url.searchParams.get('locale') ?? undefined, 'invalid', 400, 'invalid_token');
      } catch {
        return jsonResponse({ status: 'error' }, 500);
      }
    }

    if (url.pathname === '/api/subscriptions/unsubscribe') {
      const token = url.searchParams.get('token');
      if (!token || !tokenPattern.test(token)) {
        return await resultResponse(request, url, url.searchParams.get('locale') ?? undefined, 'invalid', 400, 'invalid_token');
      }

      if (request.method === 'GET') {
        const limited = await rateLimit(request, 'unsubscribe');
        if (limited) return limited;
        return await resultResponse(request, url, url.searchParams.get('locale') ?? undefined, 'unsubscribe', 200, 'confirmation_required');
      }

      if (request.method === 'POST') {
        if (!request.headers.get('content-type')?.includes('application/x-www-form-urlencoded')) {
          return jsonResponse({ status: 'invalid_request' }, 415);
        }
        const body = await readLimitedBody(request, 1024);
        if (!body) return jsonResponse({ status: 'invalid_request' }, 413);
        const parameters = new URLSearchParams(new TextDecoder().decode(body));
        if (parameters.get('confirm') !== '1' && parameters.get('List-Unsubscribe') !== 'One-Click') {
          return jsonResponse({ status: 'invalid_request' }, 400);
        }
        const limited = await rateLimit(request, 'unsubscribe');
        if (limited) return limited;
        try {
          await options.store.deleteByUnsubscribeToken(await hashToken(token));
          return await resultResponse(request, url, url.searchParams.get('locale') ?? undefined, 'unsubscribed', 200, 'unsubscribed');
        } catch {
          return jsonResponse({ status: 'error' }, 500);
        }
      }
    }

    return jsonResponse({ status: 'not_found' }, 404);
  };
}
