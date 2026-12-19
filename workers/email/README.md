# Email subscription Worker

The Worker implements double opt-in, confirmed-subscription storage, unsubscribe, rate limiting, and scheduled retention. It is disabled by default. No deployment or real email is part of the test suite.

## Data protection

- Subscription JSON is encrypted with AES-256-GCM and a random nonce per write. The email address is not stored in plaintext.
- A separate HMAC-SHA-256 key creates blind indexes for email lookup and rate limiting. Raw email addresses and IP addresses are not used as database keys.
- Confirmation and unsubscribe tokens are random 256-bit values. Only their SHA-256 hashes are stored.
- D1 transactions make confirmation and token consumption atomic. Expired and replayed tokens fail.
- Responses do not reveal whether an address is already subscribed. Request bodies are capped, tokens have a strict format, and API responses use `no-store`, `no-referrer`, and anti-framing headers.
- Keep the two encryption/index keys independent and backed up securely. Loss of either key requires a planned data migration; key rotation is not automatic.

## Endpoints

- `POST /api/subscriptions` accepts JSON and sends a localized confirmation email. Limits: 5 requests per client IP per 15 minutes and 3 per email address per hour.
- `GET /api/subscriptions/confirm?token=…&locale=…` shows a localized confirmation form and does not mutate state, so mail scanners cannot confirm subscriptions. `POST` with `confirm=1` atomically confirms a token within 24 hours. Browser requests receive localized HTML; API clients receive JSON.
- `GET /api/subscriptions/unsubscribe?token=…&locale=…` shows a confirmation page and does not delete anything. This avoids accidental deletion by link prefetchers.
- `POST /api/subscriptions/unsubscribe?token=…` accepts either `confirm=1` from the browser form or `List-Unsubscribe=One-Click` from a mail client. Deletion responses are generic, including for unknown tokens.

Confirmation and unsubscribe routes allow 30 requests per client IP per 15 minutes. Rate-limit counters use fixed windows and keyed hashes, not raw identifiers.

## Local development

1. Copy `.dev.vars.example` to `.dev.vars` and generate two different keys with `openssl rand -hex 32`.
2. Keep `SUBSCRIPTIONS_ENABLED=false` and `EMAIL_SEND_ENABLED=false` until you intentionally want to exercise the configured Worker. Tests use fakes and never call Mailchannels.
3. Apply the migration to local D1 and start the Worker:

```sh
npm run worker:d1:local
npm run worker:dev
```

The browser form remains disabled unless `PUBLIC_SUBSCRIPTIONS_ENABLED=true` is set for the Astro build. Worker secrets must never use a `PUBLIC_` prefix.

## Production setup — deliberate owner action

The checked-in `wrangler.jsonc` contains a placeholder D1 database ID and disabled delivery flags. Do not deploy it unchanged.

1. Create the D1 database and replace `database_id` in `wrangler.jsonc`:

```sh
npx wrangler d1 create leakfolio-subscriptions
```

2. Apply `workers/email/migrations/0001_initial.sql` to the remote database:

```sh
npx wrangler d1 migrations apply leakfolio-subscriptions --remote --config wrangler.jsonc
```

3. Set independent secrets; do not commit them:

```sh
openssl rand -hex 32
npx wrangler secret put SUBSCRIPTION_ENCRYPTION_KEY --config wrangler.jsonc
npx wrangler secret put SUBSCRIPTION_INDEX_KEY --config wrangler.jsonc
```

4. Enable Mailchannels for the Worker, verify the sender domain, and configure any required sender authentication. Set `MAIL_FROM` to the verified address. Test with a provider-approved test address before enabling public signups.
5. Only after those checks, set `SUBSCRIPTIONS_ENABLED=true` and `EMAIL_SEND_ENABLED=true`, set `PUBLIC_SUBSCRIPTIONS_ENABLED=true` for the static build, and deploy with `npm run worker:deploy`. New subscription requests return 503 `not_configured` unless storage, secrets, and both enablement flags are present. Confirmation, unsubscribe, and retention require only storage and secrets, so users can still manage existing subscriptions while new signups or sending are paused.

## Retention and alert dispatch

The cron trigger runs daily at 03:17 UTC. It deletes confirmed subscriptions whose `last_activity_at` is at least 90 days old, expired pending subscriptions, and rate-limit windows older than two days. Scheduled retention depends only on storage and secrets, not on either feature flag, so pausing signups or sending does not stop deletion.

`last_activity_at` is set at confirmation. A future breach-alert dispatcher must call `markActive()` for recipients whenever alerts are sent; `listConfirmed()` is the decryption boundary for that dispatcher. Breach-alert dispatch itself is not implemented in this step.

## Verification

```sh
npm test
npx tsc --noEmit
npm run check
npm run build
```

The tests cover the handler, localized HTML and email templates, mocked Mailchannels requests, and real local D1 behavior through Miniflare: encryption, blind indexes, atomic confirmation, replay/expiry, resubscription, unsubscribe, rate limits, activity updates, and scheduled deletion. They do not deploy infrastructure or send real email.
