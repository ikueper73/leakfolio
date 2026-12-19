# Leakfolio

Leakfolio is a privacy-first, open-source overview of verified public data breaches. It is designed to explain what happened, how urgently a reader should act, and what to do next — without accounts, advertising, analytics, or tracking.

The project targets a static Astro site on Cloudflare Pages, with minimal Cloudflare Workers for ingestion and double-opt-in email delivery through Mailchannels. The intended production site is `https://leakfolio.org`.

## Current status

This repository contains a development vertical slice, not a launch-ready service.

Implemented:

- Strict breach-event validation and deterministic criticality scoring.
- Publication checks requiring one vendor source and two distinct non-vendor sources.
- Manual HIBP and CISA KEV ingestion adapters that always write pending candidates.
- Static EN/DE/FR/ES overview, archive, detail, about, and privacy pages.
- A rolling 12-month current overview and feeds; older verified records remain in the archive.
- Local follow, dismiss, category, search, and filter preferences using `localStorage`.
- Client-side locale navigation with a persistent local language choice and working controls after page swaps.
- Localized criticality scores and explanations on every overview card and detail page.
- Localized RSS 2.0 and Atom category feeds.
- A disabled-by-default subscription Worker with encrypted D1 storage, localized double opt-in and unsubscribe, a Mailchannels adapter, rate limiting, and scheduled 90-day retention.
- External-only production scripts/styles and post-build Content Security Policy and XML checks.
- Repeatable Playwright interaction checks, axe-core WCAG scans, emulated-3G Lighthouse audits, and CI.

Ten recent verified records curated on 19 December 2026 populate the current overview and feeds. Canva (2019) and MyFitnessPal (2018) remain historical development fixtures in the archive. All records require periodic source and fact rechecking; this is still not a launch-ready service.

## Requirements

- Node.js 22.23.4 or newer
- npm 9.6.5 or newer

### Node.js version policy

- `engines.node` (`>=22.23.4`) is the oldest supported Node.js release. CI tests that exact release, the latest Node 22, and the latest Node 24.
- `@types/node` is pinned exactly to the oldest supported major (currently 22.x), so type checks cannot accept APIs missing from that runtime. Dependabot ignores major `@types/node` updates.
- Raising the minimum Node.js major requires one change that updates `engines.node`, the CI matrix, `@types/node`, and this section together.
- Adding a newer Node.js major to the CI matrix does not change `@types/node`.
- Every CI matrix entry is a required `verify (<version>)` status check on `main`. Update branch protection and the governance docs in the same change as the matrix, or pull requests stay blocked.

## Local development

```sh
npm ci
npm run dev
```

Astro prints the local URL. The root page chooses a locale from local storage, browser languages, then English.

## Verification

```sh
npm ci
npm run license:validate
npm run governance:validate
npm audit --audit-level=high
npm test
npm run check
npx tsc --noEmit
npm run data:validate
npm run build
npm run license:validate -- --published-output
```

`npm run build` validates the data, creates the static site, rejects inline scripts/styles or a missing/unexpected CSP in generated HTML, and checks every generated feed for well-formed XML. The CI workflow runs these checks and the browser audit on pushes and pull requests with a read-only token. Optional native dependencies are required for Astro, so use normal `npm ci`, not `npm ci --omit=optional`.

The test suite covers schemas, score boundaries, verification rejection, ingestion normalization, locale consistency, RSS/Atom parsing, retention cutoffs, email confirmation success/expiry/replay/failure flows, dependency license classification, and governance invariants. Subscription tests use in-memory fakes, mocked Mailchannels requests, and local D1 through Miniflare; they send no messages and deploy nothing.

### Frontend and feed audits

```sh
npm run build
npx playwright install chromium
npm run audit:frontend

# Validate the aggregate feed in each locale and format with the W3C service.
npm run validate:feeds:w3c

# Or submit every generated feed (80 files) for W3C validation.
npm run validate:feeds:w3c -- --all
```

The browser audit checks same-document locale and header-navigation switches, persistence, criticality explanations, preferences, filters, and disabled plus mocked configured subscription flows. It runs axe-core against every generated page in light mode and representative pages in dark mode. Lighthouse uses mobile emulation, 1.6 Mbps down / 768 Kbps up, 300 ms RTT, 4× CPU slowdown, and CDN-style Brotli/gzip compression; LCP and interactive must both be below 2000 ms. Set `CHROME_PATH` to use an existing Chromium binary or `LIGHTHOUSE_JSON` to save the full report. Keep `PUBLIC_SUBSCRIPTIONS_ENABLED` identical for the build and audit; the audit asserts the rendered flag before mocking both subscription flows. The W3C script submits public feed content by direct input and is not part of CI.

Local evidence from 19 December 2026: all interaction checks passed, axe-core passed 65 light-mode pages and 8 dark-mode pages, Lighthouse reported 1510 ms for LCP and interactive, and all 80 feeds were W3C-valid. The W3C service also reports non-fatal `DuplicateUpdated` warnings where records share an accurate `last_updated` timestamp and `ImplausibleDate` warnings for the epoch timestamp used by empty category feeds. Direct-input `SelfDoesntMatchLocation` warnings are expected because the feeds declare their production URLs.

## Data workflow

Published records live in `data/breaches/`. Candidate ingestion output belongs in the ignored `data/candidates/` directory and must never be copied into the published dataset without curation.

```sh
# Fetch a small set of pending candidates from one public source.
npm run data:ingest -- --source hibp --limit 25
npm run data:ingest -- --source cisa --limit 25

# Recompute stored scores using each record's last_updated timestamp.
npm run data:score

# Validate records, verification, scores, source links, and locale keys.
npm run data:validate

# Regenerate data/schema.json after intentional schema changes.
npm run data:schema
```

Only the keyless HIBP breach-catalogue endpoint is used. Paid HIBP account/domain APIs are out of scope. See `data/breaches/README.md` for curation rules and `docs/CRITICALITY_MODEL.md` for scoring.

## Privacy and email

Service, category, language, and dismissed-breach preferences stay in the browser. Email addresses are never written to local storage by the subscription form.

Email delivery is deliberately disabled by default. The form makes no subscription request unless `PUBLIC_SUBSCRIPTIONS_ENABLED=true` is explicitly configured, and new subscription requests return HTTP 503 `not_configured` until D1, both secrets, and both enablement flags are present. Confirmation, unsubscribe, and retention require only storage and secrets. Encrypted storage, scanner-safe localized double opt-in, the Mailchannels adapter, abuse controls, unsubscribe handling, and the **90-day** deletion job are implemented and tested locally. Production D1/Mailchannels verification and breach-alert dispatch remain separate launch tasks; the dispatcher must call `markActive()` when sending alerts. See `workers/email/README.md`.

## Translations

`locales/en.json` is the source of truth. German, French, and Spanish launch strings completed community review by designated reviewer `ikueper73`, who is the sole current reviewer for EN/DE/FR/ES; English remains the source locale. Validation checks matching leaf keys, required breach strings, and placeholder consistency; future updates still require designated review. See `locales/README.md` before editing translations.

## Governance and contributing

See `.github/CONTRIBUTING.md` for development and review workflows, `docs/GOVERNANCE.md` for roles and decision rules, `docs/RFC/README.md` for criticality/privacy changes, and `ROADMAP.md` for launch status. Community, security, privacy, threat-model, translation, source-curation, issue, and pull-request policies are included.

`ikueper73` is the sole current maintainer, breach curator, security responder, and EN/DE/FR/ES translation reviewer. While they are the only maintainer, they may review and merge their own changes; the two-person rules return once a second maintainer or curator is appointed (see `docs/GOVERNANCE.md`). GitHub requires pull requests and passing `verify (22.23.4)`, `verify (22)`, and `verify (24)` checks on `main`, enforces linear history, and blocks force pushes/deletions. The approval count remains zero because GitHub does not allow the owner to approve their own pull requests. Dependabot alerts/security updates and private advisory reporting are enabled. Workflow defaults are read-only, and CI Actions are pinned to full commit SHAs with repository-wide SHA pinning required. CODEOWNERS/rulesets, additional independent reviewers, team permissions, backup contacts, and PGP remain owner configuration tasks.

## Security

Production HTML uses external scripts and styles with a strict CSP. Cloudflare response headers still need to add protections that cannot be delivered reliably through a meta tag, including `frame-ancestors`, HTTPS redirects, and HSTS.

`npm audit` currently reports four moderate transitive advisories through Astro's SVGO/CSS dependency chain. No non-breaking fix was reported by npm; this needs review before launch rather than an automatic force-downgrade.

Private GitHub Security Advisory reporting is enabled for maintainers. `security@leakfolio.org` is reserved but unmonitored; do not send sensitive reports there or open public issues. See `.github/SECURITY.md` for the reporting link and remaining owner actions.

## Remaining Phase 1 work

- Periodically recheck curated breach records and the terms of any additional sources.
- Complete the open items in `docs/PRIVACY.md` (controller identity, full privacy page, provider DPAs, account security, rights-request tooling). No DPIA is required. The privacy contact is privacy@leakfolio.org, and legal/privacy review of the privacy policy was completed on 19 December 2026.
- Implement scheduled ingestion and the production verification workflow.
- Verify the production D1/Mailchannels configuration and implement breach-alert dispatch before enabling email.
- Complete the interactive cross-browser review, then rerun the browser audits against production. The manual WCAG 2.1 AA review passed on 19 December 2026.
- Complete Cloudflare deployment, D1/Mailchannels verification, and response headers. Nothing in this slice deploys the site or sends real email.

## License

Code is published under the MIT License. The original curated dataset in `data/breaches/` is dedicated to CC0 1.0; third-party material retains its own terms. HIBP's CC BY 4.0 attribution/link requirements and CISA KEV's CC0 1.0 dedication have been checked against their official sources. See `LICENSE`, `data/LICENSE.md`, `data/sources/sources.json`, and `DEVELOPMENT_PLAN.md`.

`npm run license:validate` fails closed on missing or unapproved lockfile licenses. Permissive licenses are allowlisted; unmodified MPL-2.0 audit/build tools and optional `@img/*` native build dependencies have narrow, documented exceptions in `scripts/license-policy.json`. Development-only exceptions must retain npm's dev flag and have no production-graph path; Astro's CSS build-chain exception requires an explicit reviewed production-graph path. After the build, `npm run license:validate -- --published-output` rejects `node_modules` paths and covered package/license markers in `dist`. The enforced marker scan covers static `dist`; Worker bundles and binary/source redistribution require separate review before release. Any image-delivery feature also requires a new license review. Direct dependencies are exactly pinned, Dependabot checks npm and Actions weekly, and high/critical npm audit findings block CI.
