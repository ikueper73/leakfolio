# Leakfolio public roadmap

Leakfolio has no fixed launch date. Phases ship when their acceptance criteria, including human review, are met. This roadmap mirrors `DEVELOPMENT_PLAN.md`; implementation evidence does not substitute for community, legal, accessibility, or production review.

## Phase 1 — Shippable MVP

**Status: implementation and automated verification in progress.**

Implemented and locally verified:

- Static multilingual overview, archive, detail, about, and privacy pages.
- Verified breach schema, deterministic criticality scoring, and localized explanations.
- Local preferences, search/filtering, client-side locale navigation, and RSS/Atom feeds.
- Disabled-by-default encrypted D1 subscriptions, double opt-in, unsubscribe, Mailchannels adapter, abuse controls, and retention.
- CI for tests, types, data, builds, browser interactions, accessibility, licenses, and dependency audits.
- DE/FR/ES community translation review recorded with designated reviewer `ikueper73`.
- `ikueper73` recorded as sole current maintainer, curator, security responder, and EN/DE/FR/ES reviewer; independent-review requirements remain unchanged.

Still required before launch:

- Manual WCAG 2.1 AA and interactive cross-browser review.
- Legal/privacy review, DPIA, DPO/privacy contact, and published policy approval.
- Scheduled ingestion and the production verification workflow.
- Production D1/Mailchannels verification, breach-alert dispatch, and end-to-end double opt-in.
- Cloudflare deployment, response headers, real-CDN performance checks, and source/fact rechecking.

## Phase 2 — Additional sources and feeds

**Status: planned.**

- Five actively ingesting sources.
- Per-service feeds for the top 50 services.
- Search results below 500 ms.
- Opt-in browser push on Chrome, Firefox, and Safari.
- Criticality model v2 through the public RFC process.

## Phase 3 — Community curation and verification

**Status: governance prepared; tools planned.**

- GitHub-based breach proposal and verification workflow.
- Verification-status and dispute/flagging interfaces.
- Source reputation scoring.
- Community translation workflow with designated reviewers.
- Published translation guide and expansion beyond the current sole-reviewer assignments, including a second qualified curator for independent breach-data approval and reviewers for future locales.

## Phase 4 — Enhanced alerting and polish

**Status: planned.**

- Immediate, daily, and weekly alert frequency options.
- Rolling 12-month overview with older verified records in the archive.
- Preference export/import.
- Lighthouse scores above 95 on all pages.
- At least two community-contributed languages merged.

## Sustainability

The intended funding model is grants, with Prototype Fund and NLnet as candidates. The project will not rely on advertising, tracking, freemium restrictions, or data sales.

## Governance

See `docs/GOVERNANCE.md` for roles and decision rules, `docs/RFC/README.md` for model changes, `.github/SECURITY.md` for vulnerability reporting, and `.github/CONTRIBUTING.md` for contributions.
