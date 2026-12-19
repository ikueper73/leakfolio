# Development Plan: Leakfolio

## Executive Summary

Leakfolio (leakfolio.org) is a privacy-first, open-source web application that aggregates verified public data breaches affecting consumer products and services, presents them in a calm, jargon-free overview sorted by criticality, and lets users subscribe to alerts for the specific products they care about — all without requiring an account. The system ingests breach data from multiple public sources (Have I Been Pwned, CERT advisories, vendor bulletins), normalizes it into a common schema, applies a transparent criticality scoring model, and delivers alerts via email (double opt-in) and RSS/Atom feeds. Built as a static-first web app with a minimal backend for ingestion and email delivery, it launches globally in English, German, French, and Spanish using machine translation with community review, then adopts community-provided translations for later languages and updates. The design strictly honors data minimization, purpose limitation, and GDPR data-protection-by-design principles. The MVP roadmap spans 4 phases, starting with a shippable multilingual MVP (overview page + email/RSS alerts + 2 data sources) and progressing to community-driven curation and additional alert channels.

---

## Section A — Requirements & Scope

### A.1 Functional Requirements

| # | Requirement | Description | Priority |
|---|------------|-------------|----------|
| FR-1 | Breach ingestion | Automated collection of breach data from approved public sources on a scheduled basis (minimum daily). | Must |
| FR-2 | Normalization | Transform heterogeneous source data into a unified "breach event" schema (see Section B.2). | Must |
| FR-3 | Verification | Cross-source confirmation and vendor-statement verification before a breach is published (see Section B.3). | Must |
| FR-4 | Criticality scoring | Assign each breach a transparent, explainable criticality score (see Section C). | Must |
| FR-5 | Overview UI | A calm, uncluttered, sortable list of current breaches with clear, actionable guidance per item. | Must |
| FR-6 | Subscription/alerting | Users can subscribe to alerts for specific products/services via email (double opt-in) or RSS/Atom. | Must |
| FR-7 | Preference management | Users can select which products/categories they care about; stored locally in the browser by default. | Must |
| FR-8 | Multilingual UI | Full UI, alert emails, and breach-action guidance available in EN, DE, FR, ES at launch. | Must |
| FR-9 | Language switcher | Users can switch language; choice stored locally (localStorage), never server-side. | Must |
| FR-10 | Breach detail view | Each breach has a detail page with plain-language explanation and recommended actions. | Must |
| FR-11 | Search/filter | Users can search and filter the breach list by service name, category, or criticality. | Should |
| FR-12 | RSS/Atom feeds | Per-category and per-service feeds for alert delivery without email. | Should |

### A.2 Non-Functional Requirements

| # | Requirement | Description | Target |
|---|------------|-------------|--------|
| NFR-1 | Privacy / data minimization | No account required. No tracking, no analytics, no ads. Minimum data collected for email alerts is the email address itself (double opt-in, auto-deletable). | Absolute |
| NFR-2 | Accessibility | WCAG 2.1 AA compliance. Semantic HTML, keyboard navigation, screen-reader support, sufficient color contrast. | Must |
| NFR-3 | Performance | Overview page loads in < 2s on 3G. Static-first architecture with CDN caching. | Must |
| NFR-4 | Internationalization (i18n) | Locale-based routing (`/en/`, `/de/`, `/fr/`, `/es/`) with browser language detection on first visit. Date/number formatting per locale (Intl API). Language switcher stores choice in localStorage. Launch strings are machine-translated and community-reviewed; later languages and updates use a community contribution workflow without code changes. | Must |
| NFR-5 | Open-source licensing | Entire project published under an OSI-approved license. All dependencies must have compatible licenses (no copyleft conflict with chosen license). Public roadmap. | Must |
| NFR-6 | Purpose limitation | The project exists only to improve end-user security. No ads, no tracking, no selling/sharing of user data, no engagement dark patterns. Stated as a design principle in README and about page. | Absolute |
| NFR-7 | RTL readiness | Layout uses logical CSS properties (margin-inline, padding-inline, etc.) to support future RTL languages (Arabic, Hebrew) without rewrite. | Should |
| NFR-8 | Security | HTTPS only. Content Security Policy. No inline scripts. Dependency scanning in CI. | Must |

**Geographic scope:** the service is global from day one; launch language coverage remains EN/DE/FR/ES.

### A.3 Explicit Non-Goals for v1

1. **No dark-web monitoring** — we only aggregate verified, public breach data.
2. **No identity-theft insurance or remediation services** — we inform, we do not sell services.
3. **No vulnerability scanning of user devices** — we do not scan, probe, or interact with user systems.
4. **No user accounts or profiles** — preferences are stored locally; email subscriptions are minimal and separable.
5. **No social features** — no comments, sharing leaderboards, or engagement mechanics.
6. **No mobile native apps** — responsive web only for v1.
7. **No real-time alerting** — daily digest is sufficient for v1; real-time may come later.
8. **No breach data sales or API access for third parties** — data is for end-user protection only.

---

## Section B — Data Source Research

### B.1 Candidate Public Breach-Data Sources

| # | Source | Availability | License/Terms | Update Freq | Format | Cost / Rate Limits |
|---|--------|-------------|---------------|-------------|--------|--------------------|
| 1 | **Have I Been Pwned (HIBP)** — breach catalogue only | Keyless JSON API: `GET /api/v3/breaches` returns the full breach catalogue (service name, domain, breach/added dates, affected-user count, description, data classes, `IsVerified` flag). Verified live during planning — no API key required. Account-search endpoints (`breachedaccount`, domain search) require a paid key and are **out of scope**: Core tier is personal use only; Pro (required for third-party monitoring) starts at $379/month. | **CC BY 4.0**, confirmed against [HIBP's official API terms](https://haveibeenpwned.com/API/v3#License); attribution and a visible link to haveibeenpwned.com are required | Near real-time for new breaches | JSON API | None for the catalogue endpoint. Paid tiers (Core/Pro/High RPM) not used. |
| 2 | **US CISA / CERT advisories** | Public RSS + web | CISA KEV is **CC0 1.0**, confirmed by the [official KEV license](https://www.cisa.gov/sites/default/files/licenses/kev/license.txt); third-party links retain their own terms | Daily | RSS, HTML, JSON API | None |
| 3 | **BSI (German CERT)** | Public RSS + web | Open data, attribution required | Weekly | RSS, HTML, PDF | None |
| 4 | **Vendor security bulletins** (Microsoft MSRC, Apple, Google, Mozilla, etc.) | Public RSS + web | Varies by vendor; generally fair use with attribution | Varies (event-driven) | RSS, HTML, JSON | None; rate limits vary |
| 5 | **GDPR enforcement tracker / CNIL, DPA breach notifications** | Public web | Varies by jurisdiction; generally public records | Weekly | HTML, PDF | None |
| 6 | **BleepingComputer / The Record (press aggregators)** | Public RSS | © respective publisher; fair use with attribution + link | Daily | RSS, HTML | None for RSS; API may require permission |
| 7 | **OpenCVE / CVE databases** (for software vulnerabilities leading to breaches) | Public API | Public domain (NVD) / various | Daily | JSON API | NVD: rate-limited without API key |

> **Note**: Exact terms of use for each additional source must be verified before integration. HIBP is used **only** via its free, keyless breach catalogue endpoint — the paid API (account/domain search) is out of scope per the owner's decision (see Section H, resolved decisions). HIBP's **CC BY 4.0** license and attribution requirements are confirmed in its [official API terms](https://haveibeenpwned.com/API/v3#License). CISA KEV's **CC0 1.0** license is confirmed in its [official license file](https://www.cisa.gov/sites/default/files/licenses/kev/license.txt); third-party links retain their own terms, and CISA logos or seals must not imply endorsement.

### B.2 Normalization Schema: "Breach Event"

All ingested data is transformed into a unified JSON schema:

```json
{
  "id": "string (UUID, generated)",
  "service_name": "string (untranslated, e.g. 'Dropbox')",
  "vendor": "string (untranslated, e.g. 'Dropbox Inc.')",
  "category": "enum [software, hardware, iot, financial, health, social, gaming, retail, other]",
  "date_discovered": "ISO 8601 date",
  "date_occurred": "ISO 8601 date (nullable)",
  "severity": "enum [low, medium, high, critical] (source-reported)",
  "data_classes_exposed": "array of enum [email, password_hash, password_plaintext, name, address, phone, financial, health, government_id, other]",
  "affected_users_estimate": "integer (nullable, 'to verify' if unconfirmed)",
  "verified_status": "enum [pending, verified, disputed, retracted]",
  "verification_sources": "array of { source_name, source_url, confirmed_at }",
  "dispute": "object { opened_at, evidence_urls } (required when verified_status is disputed, otherwise absent)",
  "source_urls": "array of string (URLs to original reports)",
  "recommended_action": "object with i18n keys: { action_key: string, severity_level: enum }",
  "criticality_score": "integer (0-100, computed per Section C)",
  "criticality_explanation": "object with i18n keys explaining the score in plain language",
  "ingested_at": "ISO 8601 datetime",
  "last_updated": "ISO 8601 datetime"
}
```

### B.3 Verification Policy

Only **verified** breaches are published. Verification requires:

1. **Vendor confirmation** — the affected vendor has publicly acknowledged the breach (blog post, press release, regulatory filing, or direct statement).
2. **Cross-source confirmation** — at least **two independent sources** report the same breach with matching core facts (service name, data classes, approximate timeline).
3. **No unverified claims** — press reports without vendor confirmation are held in `pending` status and not shown in the public overview. `retracted` records are not shown either.
4. **Community flagging** — designated curators (see Section G) can flag disputes through the public GitHub workflow; disputed breaches are labeled, not silently removed. A disputed record keeps its verification evidence, records the dispute date and evidence URLs, and stays on the overview, detail page, and feeds with a visible "disputed" label. No Leakfolio user account is introduced.
5. **Retraction handling** — if a source retracts or corrects a report, the breach event is updated and subscribers are notified of the change.

---

## Section C — Criticality Model

### C.1 Principles

The criticality score must be:
- **Transparent** — every factor and its weight is public and version-controlled.
- **Explainable** — each breach shows a plain-language explanation of its score.
- **Community-scrutinable** — the scoring algorithm is open source and changes are proposed through a community RFC process, with core-maintainer review and veto.
- **Understandable to non-experts** — the UI shows a simple label (Low / Moderate / High / Critical) with a one-sentence rationale.

### C.2 Scoring Factors

| Factor | Weight | Rationale |
|--------|--------|-----------|
| Data classes exposed | 0-30 pts | Plaintext passwords (30) > password hashes (20) > financial data (25) > health data (25) > government ID (20) > email+name (10) > email only (5) |
| Credentials involved | 0-20 pts | Direct credential exposure (20) > password reset required (15) > no credentials (0) |
| Vendor confirmation | 0-15 pts | Confirmed by vendor (15) > confirmed by regulator (12) > multiple independent sources (8) > single source (0, not published) |
| Affected users (estimate) | 0-15 pts | >100M (15) > 10M-100M (12) > 1M-10M (8) > 100K-1M (5) > <100K (2) > unknown (5, marked "to verify") |
| Time since discovery | 0-10 pts | <7 days (10) > 7-30 days (7) > 30-90 days (4) > >90 days (1) |
| Mitigation available | 0-10 pts | No mitigation possible (10) > password change helps (5) > vendor auto-remediated (0) |

**Total: 0-100 points**

### C.3 Score-to-Label Mapping

| Score | Label | UI Color | Meaning |
|-------|-------|----------|---------|
| 80-100 | Critical | Red (accessible) | Immediate action required |
| 55-79 | High | Orange (accessible) | Action recommended within days |
| 30-54 | Moderate | Yellow (accessible) | Review when convenient |
| 0-29 | Low | Green (accessible) | Informational |

### C.4 Plain-Language Explanation

Each breach displays a generated explanation like:
> "This breach is rated **High** because passwords and email addresses were exposed, the vendor has confirmed it, and over 5 million accounts were affected. We recommend changing your password on this service and anywhere else you reused it."

The explanation is assembled from i18n-translatable template strings, not hardcoded English.

---

## Section D — Architecture & Tech Stack

### D.1 Selected Architecture

```
┌─────────────────────────────────────────────────────┐
│                   CDN / Static Hosting               │
│              (Cloudflare Pages)                      │
├─────────────────────────────────────────────────────┤
│                                                      │
│  ┌──────────────┐   ┌──────────────┐               │
│  │   Frontend    │   │  RSS/Atom    │               │
│  │  (Static SSG) │   │   Feeds      │               │
│  │  Astro        │   │  (generated) │               │
│  └──────┬───────┘   └──────┬───────┘               │
│         │                   │                        │
│         └───────┬───────────┘                        │
│                 │                                    │
│         ┌───────▼────────┐                          │
│         │  Breach Data   │                          │
│         │  (JSON files)  │                          │
│         │  in Git repo   │                          │
│         └───────┬────────┘                          │
│                 │                                    │
├─────────────────┼────────────────────────────────────┤
│                 │         Backend (minimal)          │
│         ┌───────▼────────┐                          │
│         │  Ingestion     │                          │
│         │  Pipeline      │                          │
│         │  (Cloudflare   │                          │
│         │   Workers)     │                          │
│         └───────┬────────┘                          │
│                 │                                    │
│         ┌───────▼────────┐   ┌──────────────┐      │
│         │  Verification   │   │  Email      │      │
│         │  Queue          │──▶│  Delivery   │      │
│         │  (Manual +      │   │  (Double    │      │
│         │   automated)    │   │   opt-in)   │      │
│         └─────────────────┘   └──────────────┘      │
│                                                      │
└─────────────────────────────────────────────────────┘
```

**Key architectural decisions:**

1. **Static-first frontend** — the breach overview is pre-rendered as static pages, rebuilt on each data update. This eliminates server-side user data, maximizes privacy, and minimizes cost.
2. **Breach data in Git** — normalized breach events are stored as JSON files in the repository. This provides version history, community review via PRs, and zero database cost.
3. **Minimal backend** — only two server-side components: (a) an ingestion pipeline that fetches and normalizes source data, and (b) an email delivery service for double opt-in alerts. Both run as Cloudflare Workers; email delivery uses Mailchannels and an encrypted D1 subscription store.
4. **No account/profile database** — preferences live in localStorage; only the minimal encrypted subscription records needed for alert delivery are stored in D1.

### D.2 Stack Options Comparison

| Criteria | Option A: Astro + Cloudflare | Option B: Next.js + Vercel | Option C: 11ty + Netlify |
|----------|------------------------------|----------------------------|--------------------------|
| Static-first | Excellent (Astro is SSG-first) | Good (SSG possible, but SSR-first) | Excellent (pure SSG) |
| i18n support | Built-in i18n routing | Good (next-i18next) | Good (eleventy-i18n plugin) |
| Backend/serverless | Cloudflare Workers (excellent integration) | Vercel Edge Functions | Netlify Functions |
| Email delivery | Workers + Mailchannels | Vercel + external API | Netlify + external API |
| Learning curve | Moderate | Moderate | Low |
| License | MIT | MIT | MIT |
| Community/ecosystem | Growing, smaller | Largest | Smaller but stable |
| Cost at scale | Very low (Cloudflare free tier generous) | Low (Vercel free tier) | Low (Netlify free tier) |
| RTL support | Good (CSS logical properties) | Good | Good |
| **Selection** | **Selected** | Not selected | Not selected |

**Selected stack: Astro + Cloudflare with Mailchannels:**
- Astro is purpose-built for content-focused, static-first sites with partial hydration — ideal for a breach overview that doesn't need heavy client-side interactivity.
- Cloudflare Workers provide a generous free tier, global edge execution, and native integration with Cloudflare Pages for seamless static + serverless deployment.
- Mailchannels provides the selected Cloudflare-native email delivery path.
- The combination keeps the entire stack on MIT-licensed, open-source-friendly tooling with no vendor lock-in for the data layer (JSON in Git).

### D.3 Alert Delivery with Minimal Data

| Channel | Data Required | Privacy Level | Implementation |
|---------|--------------|---------------|----------------|
| **Email (primary)** | Email address only | Medium — email is personal data under GDPR | Mailchannels with double opt-in; AES-GCM-encrypted D1 storage with keyed blind indexes; auto-deletion after 90 days of inactivity; one-click unsubscribe |
| **RSS/Atom (fallback)** | None | High — no personal data | Per-category and per-service feeds generated at build time |
| **Browser push (future)** | Push subscription endpoint | Medium — endpoint is personal data | Service worker + Push API; no account needed |

**Primary channel: Email via Mailchannels** with double opt-in. Justification: email is the most accessible channel for non-tech-savvy users, and double opt-in ensures consent. The email address is the only personal data stored, it is encrypted at rest, and subscribers can delete their data with one click.

**Fallback channel: RSS/Atom feeds.** Justification: zero personal data required, works with any feed reader, and aligns perfectly with data minimization. Every breach category and every individual service gets its own feed.

### D.4 Local Preference Storage

User product/subscription preferences are stored in `localStorage` as a JSON object:

```json
{
  "version": 1,
  "language": "de",
  "subscribed_services": ["dropbox", "adobe-cc", "canva"],
  "subscribed_categories": ["financial", "health"],
  "dismissed_breaches": ["breach-uuid-1", "breach-uuid-2"]
}
```

**Trade-offs:**

| Advantage | Disadvantage |
|-----------|-------------|
| Zero server-side personal data | Preferences lost if browser data is cleared |
| No account needed | No cross-device sync |
| Works offline | User must re-subscribe on new devices |
| GDPR-compliant by design | Email subscription still requires server-side storage of the email address |

**Mitigation for email:** the email subscription is managed separately from local preferences, and the browser subscription form never writes the email address to localStorage. The server stores only the encrypted subscription record, confirmation status, hashed tokens, and keyed rate-limit identifiers needed for delivery and abuse prevention. The subscription is access-logged and auto-purged after 90 days of inactivity; see `docs/PRIVACY.md` for the complete inventory.

### D.5 Internationalization (i18n) Strategy

| Aspect | Decision | Justification |
|--------|----------|---------------|
| **Translation format** | JSON files per locale (`/locales/en.json`, `/locales/de.json`, etc.) | Simple, widely supported, easy for community contributors to edit via GitHub web UI. Alternative considered: gettext/PO (more powerful but higher barrier for non-technical translators). |
| **Tooling** | Astro built-in i18n + `i18next` for runtime string interpolation | Astro handles routing and static generation; i18next handles dynamic strings in alert emails and criticality explanations. |
| **Locale detection** | 1. URL path (`/de/`) > 2. localStorage preference > 3. `Accept-Language` header > 4. Default (EN) | Respects user choice, falls back gracefully, never stores language on server. |
| **Language switcher** | Client-side; stores choice in localStorage; updates URL path with Astro ClientRouter | Fetches the static localized page and swaps it without a document reload; no application server or server-side user data created. |
| **Alert email rendering** | Server-side template rendering using the subscriber's stored language preference (stored as an ISO 639-1 code alongside the email) | The language code is the minimum data needed to render the email correctly. |
| **Date/number formatting** | `Intl.DateTimeFormat` and `Intl.NumberFormat` with locale from URL | Native browser API, no additional dependencies. |
| **Translator workflow** | Launch locales: machine translation followed by community review. Later locales and updates: 1. Copy `en.json` to `xx.json` 2. Translate values 3. Open PR 4. Per-language reviewer approves 5. CI checks for missing keys | Meets the launch requirement, then transitions to community-provided translations without code changes |
| **RTL readiness** | CSS logical properties (`margin-inline-start` vs `margin-left`); `dir="auto"` on text elements; logical property-based spacing | Adding Arabic/Hebrew later requires only translated strings and a `dir="rtl"` attribute — no CSS rewrite. |
| **Missing string handling** | CI fails if any locale is missing a key present in `en.json`; fallback to English at runtime with a visible "translation missing" indicator in dev mode | Ensures no untranslated strings reach production. |

---

## Section E — Privacy & Threat Model

### E.1 Data Inventory

| Data Element | Where Stored | Why Necessary | Retention | Legal Basis (GDPR) |
|-------------|-------------|---------------|-----------|---------------------|
| Email address | AES-GCM-encrypted Cloudflare D1 subscription store; keyed blind index for lookup | Deliver email alerts | Until unsubscribe or 90 days inactivity | Consent (Art. 6(1)(a)) |
| Subscribed service IDs | Encrypted alongside email | Know which alerts to send | Same as email | Consent (Art. 6(1)(a)) |
| Language preference | Encrypted alongside email (ISO 639-1 code) | Render alerts in correct language | Same as email | Consent (Art. 6(1)(a)) — strictly necessary for service delivery |
| Local preferences (services, categories, dismissed breaches) | Browser localStorage only | Personalize overview | Until browser data cleared | Not applicable — never leaves device |
| Language preference (UI) | Browser localStorage only | Remember UI language choice | Until browser data cleared | Not applicable — never leaves device |
| Access logs (IP, timestamp, path) | CDN/server logs | Security, abuse prevention | Target: 7 days; provider configuration must be verified | Legitimate interest (Art. 6(1)(f)) — minimized |
| Breach data (public) | Git repository, CDN | Core service data | Indefinite (public record) | Not personal data |

Hashed confirmation/unsubscribe tokens and keyed rate-limit identifiers are also processed for security; the complete intended inventory is maintained in `docs/PRIVACY.md`. No names, IP-based profiles, analytics, advertising cookies, or tracking pixels are permitted. Disabled development features are not represented as live production processing.

### E.2 Threat Model

| Threat | Impact | Likelihood | Mitigation |
|--------|--------|------------|------------|
| **Subscription email list leak** | Reveals which services a person uses — sensitive | Low | AES-GCM encryption; separate encryption and blind-index keys; hashed tokens and rate-limit identifiers; minimal retention; access logging; no third-party email tooling with data-sharing clauses |
| **Malicious/fake breach reports** | Misinformation, panic, reputational harm | Medium | Multi-source verification; vendor confirmation required; community flagging; retraction handling; source reputation scoring |
| **Source scraping bans** | Loss of data pipeline | Medium | Use official APIs where available; respect robots.txt and rate limits; diversify sources; cache aggressively; build relationships with sources |
| **Email enumeration attack** | Attacker confirms which emails are subscribed | Low | Double opt-in doesn't reveal subscription status; generic error messages; rate limiting on subscribe endpoint |
| **XSS via breach data** | Script injection through service names or descriptions | Low | All breach data rendered as static text; CSP headers; no user-generated content rendered as HTML |
| **Dependency supply chain attack** | Malicious code in npm packages | Low | Dependency scanning in CI (Dependabot, Snyk); lock files; minimal dependencies; regular audits |
| **DDoS / abuse** | Service unavailability | Medium | CDN-level protection (Cloudflare); rate limiting; static-first architecture absorbs traffic spikes |
| **GDPR complaint about email storage** | Legal risk | Low | Clear privacy policy; double opt-in records consent; one-click deletion; privacy contact privacy@leakfolio.org (a DPO is not required, see `docs/PRIVACY.md`); data processing agreement with email provider |

### E.3 GDPR Data-Protection-by-Design

1. **Data minimization (Art. 5(1)(c))** — only email address + service IDs + language code are collected for alerts. Everything else stays in the browser.
2. **Purpose limitation (Art. 5(1)(b))** — data is used exclusively for sending breach alerts. No secondary use, ever.
3. **Storage limitation (Art. 5(1)(e))** — email data auto-purged after 90 days of inactivity.
4. **Integrity and confidentiality (Art. 5(1)(f))** — encryption at rest, access logging, HTTPS only.
5. **Accountability (Art. 5(2))** — public privacy policy, open-source codebase for audit, and the privacy contact privacy@leakfolio.org.
6. **Privacy by default (Art. 25(2))** — no account required; alerts are opt-in only; no pre-ticked boxes.
7. **DPIA** — not required and not published (owner decision, 19 December 2026). Screening against the EDPB criteria found at most one criterion; `docs/PRIVACY.md` records the reasoning and when to reassess.

---

## Section F — MVP Roadmap

Phases are sequential and effort-based; there is no fixed launch date. Phase 1 ships when its acceptance criteria, including translation review, are met.

### Phase 1: Shippable MVP (Effort: Large)

**Deliverables:**
- Static overview page listing verified breaches, sorted by criticality
- Breach detail pages with plain-language guidance
- Email alert subscription (double opt-in) for specific services
- RSS/Atom feeds per category
- Full EN/DE/FR/ES launch translations (UI, emails, guidance), machine-translated and community-reviewed
- 2 data sources integrated (HIBP breach catalogue via keyless endpoint + one CERT advisory feed)
- Criticality scoring model implemented and displayed
- Language switcher with localStorage persistence
- Privacy policy and about page

**Acceptance Criteria:**
- [x] Overview page loads in < 2s on 3G (local Lighthouse audit: 1510 ms LCP and interactive with explicit 3G throttling)
- [x] All UI strings available in EN/DE/FR/ES; CI fails on missing keys
- [x] Community translation review completed for DE/FR/ES by designated reviewer `ikueper73`
- [ ] Email double opt-in flow works end-to-end with the production provider
- [x] All 80 generated RSS/Atom feeds validate against the W3C feed validator (non-fatal timestamp warnings documented in README)
- [x] Automated WCAG 2.1 A/AA axe-core audit passes (65 light-mode pages and 8 representative dark-mode pages)
- [x] Manual WCAG 2.1 AA review completed (passed, 19 December 2026)
- [x] At least 10 verified breaches displayed, each listed in the HIBP catalogue and confirmed by a vendor statement and at least one further independent report (CISA KEV is ingested as pending candidates only; no published record comes from it yet)
- [x] Criticality score and explanation visible on every overview card and detail page
- [x] Language switcher works without a document reload and persists across sessions (browser-tested)
- [x] Privacy policy reviewed and published (legal/privacy review completed 19 December 2026; goes live with the first deployment)

Automated evidence was collected locally on 19 December 2026. It does not replace production email verification or deployment checks. The manual WCAG 2.1 AA review and the legal/privacy review of the privacy policy were completed separately on 19 December 2026; the privacy contact is privacy@leakfolio.org, a DPIA is not required, and the remaining privacy items are listed in `docs/PRIVACY.md`. DE/FR/ES community translation review is recorded separately with designated reviewer `ikueper73`.

### Phase 2: Additional Sources & Feeds (Effort: Medium)

**Deliverables:**
- 3 additional data sources integrated (total: 5)
- Per-service RSS/Atom feeds
- Search and filter on overview page
- Browser push notification support (opt-in, no account)
- Improved criticality explanations with more granular factors

**Acceptance Criteria:**
- [ ] 5 data sources actively ingesting
- [ ] Per-service feeds available for top 50 services
- [ ] Search returns results in < 500ms
- [ ] Browser push works on Chrome, Firefox, Safari
- [ ] Criticality model v2 published with community RFC

### Phase 3: Community Curation & Verification Tools (Effort: Medium)

**Deliverables:**
- Community curation dashboard (GitHub-based PR workflow for breach data)
- Verification status tracking UI
- Dispute/flagging mechanism
- Source reputation scoring
- Community translation workflow for later languages and updates (contribution guide and per-language reviewer program)

**Acceptance Criteria:**
- [ ] Community members can propose breach additions via PR
- [ ] Verification workflow documented and followed
- [x] Disputed breaches are labeled, not hidden (badge, notice, and evidence links on overview, detail pages, and feeds)
- [x] At least 2 non-English languages have designated reviewers (DE/FR/ES: `ikueper73`)
- [ ] Translation guide published

Governance documents, contribution forms, reviewer rosters, and the translation guide are prepared in the repository. Launch DE/FR/ES review is recorded, and `ikueper73` is the sole current maintainer, curator, security responder, and EN/DE/FR/ES reviewer. During the sole-maintainer period (see `docs/GOVERNANCE.md`), `ikueper73` may approve their own changes. A second qualified curator, backup responders, future-locale reviewers, enforced path-specific review, and public curation/verification interfaces remain open.

### Phase 4: Enhanced Alerting & Polish (Effort: Small-Medium)

**Deliverables:**
- Alert frequency options (immediate, daily digest, weekly digest)
- Breach timeline/history view with a rolling 12-month overview and older verified breaches in the archive
- Export preferences (JSON download)
- Performance optimizations
- Additional language additions from community

**Acceptance Criteria:**
- [ ] Users can choose alert frequency
- [ ] Overview covers a rolling 12 months; older verified breaches remain accessible in the archive
- [ ] Preferences can be exported and imported
- [ ] Lighthouse score > 95 on all pages
- [ ] At least 2 community-contributed languages merged

---

## Section G — Open Source & Community

### G.1 License

**Adopted license: MIT License** (see `LICENSE`)

Justification: MIT is the most permissive OSI-approved license, maximizing adoption and contribution while remaining compatible with all dependency licenses. It allows commercial use (important for sustainability — e.g., a company could offer hosted versions) while requiring only attribution. Alternative considered: Apache 2.0 (adds patent grant, slightly more complex); AGPL (too restrictive for a project that may interact with proprietary data sources).

**Data license:** Breach facts may not be copyrightable in every jurisdiction. The original curated dataset in `data/breaches/` is dedicated under **CC0 1.0** (see `data/LICENSE.md` and `data/LICENSE-CC0.txt`); third-party material, HIBP attribution requirements, vendor statements, logos, and linked reports retain their own terms.

**Sustainability:** the funding model is based on grants, with Prototype Fund and NLnet as candidate programs. The project will not rely on freemium, advertising, tracking, or data sales.

### G.2 Repository Structure

```
leakfolio/
├── .github/
│   ├── workflows/ci.yml   # Tests, types, data/build, browser and policy gates
│   ├── dependabot.yml     # Weekly npm and Actions updates
│   ├── teams.json         # Sole current appointments: ikueper73
│   ├── CONTRIBUTING.md
│   ├── CODE_OF_CONDUCT.md
│   ├── SECURITY.md
│   ├── ISSUE_TEMPLATE/    # Bug, breach evidence, translation and RFC forms
│   └── PULL_REQUEST_TEMPLATE.md
├── data/
│   ├── breaches/          # Normalized breach events and curation policy
│   ├── sources/           # Source allowlist and onboarding policy
│   ├── LICENSE.md         # CC0 scope and third-party exclusions
│   ├── LICENSE-CC0.txt
│   └── schema.json        # JSON Schema for breach events
├── src/
│   ├── components/        # Astro components
│   ├── layouts/           # Page layouts
│   ├── pages/             # Routes (i18n-aware)
│   └── styles/            # CSS (logical properties)
├── locales/
│   ├── en.json
│   ├── de.json
│   ├── fr.json
│   ├── es.json
│   ├── reviewers.json     # Sole current EN/DE/FR/ES reviewer: ikueper73
│   ├── status.json        # Machine-translated/pending/reviewed state
│   └── README.md          # Short translation checklist
├── workers/
│   ├── ingestion/         # Data ingestion pipeline
│   └── email/             # Email delivery service
├── scripts/
│   ├── normalize.ts       # Data normalization
│   ├── verify.ts          # Verification checks
│   ├── score.ts           # Criticality scoring
│   ├── license-policy.json # Reviewed license allowlist/exceptions
│   ├── validate-licenses.ts
│   └── validate-governance.ts
├── tests/                 # Unit, integration and policy tests
├── docs/
│   ├── CRITICALITY_MODEL.md
│   ├── GOVERNANCE.md
│   ├── PRIVACY.md
│   ├── THREAT_MODEL.md
│   ├── TRANSLATION_GUIDE.md
│   └── RFC/               # Public proposal process, template and index
├── LICENSE
├── README.md
├── ROADMAP.md             # Public roadmap
└── package.json
```

### G.3 Contribution Guidelines

1. **Code contributions** — standard GitHub PR workflow; CI runs locked installation, license and governance validation, high/critical npm audit, tests, Astro/TypeScript checks, data/build validation, and browser accessibility/interaction/performance audits. Direct dependencies are exactly pinned and Dependabot checks npm and Actions weekly.
2. **Breach data curation** — community members can propose new breaches or corrections via PRs to `data/breaches/` using the evidence template. Each PR must include direct HTTPS source URLs. Curators verify against Section B.3 before merging.
3. **Verification quality** — designated curators with security backgrounds review breach-data PRs; `ikueper73` is the sole current curator. A two-person rule applies once a second curator is appointed: no breach is merged without approval from a curator who did not author it. Until then, the sole-maintainer period in `docs/GOVERNANCE.md` lets `ikueper73` approve their own changes. Enforced path-specific review remains an owner action.
4. **Translation contributions** — see G.4 below.
5. **Code of Conduct** — Contributor Covenant v2.1 is included in `.github/CODE_OF_CONDUCT.md`; the owner must still publish a monitored conduct contact before launch.

### G.4 Translation Contribution Workflow

Launch DE/FR/ES locales completed community review by designated reviewer `ikueper73`. New languages and translation updates use the community workflow below; automated key checks do not count as human review.

1. **Adding a new language**: copy `locales/en.json` to `locales/xx.json`, translate the values, open a PR. Publishing the new route also requires a maintainer-reviewed locale-list/routing change.
2. **Per-language reviewers**: each language has one or more designated reviewers recorded in `locales/reviewers.json`. `ikueper73` is the sole current reviewer for EN/DE/FR/ES; English remains the source locale. Future locales need appointed reviewers, and translators cannot be sole reviewers of their own work (except `ikueper73` during the sole-maintainer period).
3. **CI checks**: automated checks flag missing keys, empty values, and formatting inconsistencies (e.g., placeholder mismatches like `{{service_name}}`). Governance validation rejects `community-reviewed` status when the locale's reviewer roster is empty.
4. **Translation status page**: a public completion page remains planned; `locales/status.json` currently records review state.
5. **No code changes needed for strings**: translators can work entirely through GitHub's web interface — no local development environment required for the contribution itself.
6. **Style guide**: `docs/TRANSLATION_GUIDE.md` defines tone (calm, non-alarmist), terminology (e.g., how to translate "breach", "criticality"), and formatting conventions.

### G.5 Responsible Disclosure

- `.github/SECURITY.md` defines the disclosure policy. Private advisory reporting is **enabled for maintainers**; `security@leakfolio.org` is reserved but **unmonitored**, so do not send sensitive reports there. **The mailbox, monitoring/backup arrangements, and PGP key are not yet configured or published.**
- Acknowledgment target is 48 hours; resolution timeline is communicated without guaranteeing an unresolved fix date.
- Confirmed issues are published via GitHub Security Advisories after coordinated review.
- Reporters are credited or included in a hall of fame only with permission.
- The project commits to not pursuing legal action against good-faith security research that follows the policy and applicable law.

### G.6 CI and Repository Enforcement Status

Implemented locally:

- `.github/workflows/ci.yml` uses a read-only token, a 30-minute timeout, and per-ref concurrency cancellation. It runs `npm ci`, fail-closed license validation, governance validation, `npm audit --audit-level=high`, tests, Astro and TypeScript checks, data/build validation, a published-output license scan, and Playwright/axe-core/Lighthouse audits.
- `scripts/validate-licenses.ts` checks every lockfile package against `scripts/license-policy.json`; unknown licenses fail closed. Development-only MPL exceptions require npm dev metadata and no production-graph path. Astro's MPL CSS build-chain exception requires an explicit reviewed production-graph path, and optional `@img/*` native-build exceptions remain narrow. A post-build scan rejects `node_modules` paths and covered package/license markers in `dist`; further review is required before redistribution.
- `scripts/validate-governance.ts` parses CI YAML and checks required policies/templates, MIT and CC0 license texts, exact CI run steps, read-only permissions, timeout/concurrency, roster structure/unique usernames, and translation-review invariants. Empty rosters do not waive the human review policy; future-locale rosters remain unassigned until appointed.
- Issue/PR templates, Dependabot configuration, contribution/code-of-conduct/security policies, governance/RFC/privacy/threat-model/translation guides, source/data curation rules, and `ROADMAP.md` are present.

Verified GitHub enforcement: `main` requires pull requests and passing, up-to-date `verify (22.23.4)`, `verify (22)`, and `verify (24)` checks (including administrators), requires linear history, and blocks force pushes/deletions. The approval count is zero because GitHub does not allow the sole owner to approve their own pull requests; this does not waive the human review policy. Dependabot alerts/security updates and private vulnerability reporting are enabled. Workflow defaults are read-only; CI Actions use full commit SHAs and repository-wide SHA pinning is required.

Owner actions still required (tracked in `docs/GOVERNANCE.md`): when available, appoint a second qualified curator (ending the sole-maintainer period), backup security/conduct responders, and future-locale reviewers; configure CODEOWNERS or rulesets, team permissions, and role-specific approval quotas; publish monitored security/conduct contacts and PGP key (privacy contact: privacy@leakfolio.org); and restrict workflow/production permissions before deployment.

---

## Section H — Owner Decisions

**Open questions remaining:** None.

**HIBP API terms:** HIBP's paid API tiers are out of scope (Core = personal use only; Pro, required for monitoring on behalf of third parties, starts at $379/month). Decision: use **only the free, keyless breach catalogue endpoint** (`GET https://haveibeenpwned.com/api/v3/breaches`) for ingestion — no paid API, no web scraping. The endpoint was tested live during planning and returns all fields needed for normalization (service, domain, dates, affected count, data classes, verification flag).

**Project name and domain:** **Leakfolio**, using **leakfolio.org**.

| # | Decision | Owner selection | Plan implementation |
|---|----------|-----------------|---------------------|
| 1 | Email delivery provider | **b) Mailchannels** | Cloudflare Workers with Mailchannels (Sections D.1-D.3) |
| 2 | Hosting provider | **a) Cloudflare** | Astro on Cloudflare Pages with Cloudflare Workers (Sections D.1-D.2) |
| 3 | Initial language quality | **d) Machine translation + community review** for launch; move to **c) community translation** later | DE/FR/ES machine translations reviewed by designated reviewer `ikueper73`; community workflow for later languages and updates from Phase 3 |
| 4 | Breach data retention | **a) 12 months** | Rolling 12-month overview; older verified breaches remain in the archive |
| 5 | Monetization/sustainability | **b) Grants** | Prototype Fund and NLnet as candidate programs; no freemium, advertising, tracking, or data sales |
| 6 | Geographic scope | **a) Global from day one** | Global service with EN/DE/FR/ES launch locales |
| 7 | Criticality model governance | **b) Community RFC process** | Community RFC with core-maintainer review and veto (Section C.1) |
| 8 | Launch timeline | **a) No fixed date — ship when ready** | Phase 1 ships when its acceptance criteria, including translation review, are met |
| 9 | Email inactivity retention | **90 days** | Delete inactive subscriptions after 90 days (Sections D.3-D.4 and E) |

---

## Appendix A — Glossary

| Term | Definition |
|------|------------|
| Breach event | A single verified instance of a data breach at a specific service |
| Criticality score | A 0-100 numerical rating of how urgently a user should act on a breach |
| Double opt-in | Email subscription flow where the user must confirm via a link sent to their email |
| Data classes | Categories of exposed data (e.g., email, password hash, financial) |
| SSG | Static Site Generation — pre-rendering pages at build time |
| i18n | Internationalization — designing software for easy adaptation to different languages |
| RTL | Right-to-left — text direction used by Arabic, Hebrew, and other languages |
| DPIA | Data Protection Impact Assessment — a GDPR-required risk analysis for high-risk processing |

## Appendix B — Dependency License Audit (Current)

| Dependency group | License | CI treatment |
|------------------|---------|--------------|
| `@astrojs/rss`, `astro`, `i18next`, `zod` | MIT | Allowed runtime dependencies |
| `@astrojs/check`, `@types/node`, `fast-xml-parser`, `fast-xml-validator`, `miniflare`, `parse5`, `tsx`, `vitest` | MIT | Allowed development/build dependencies |
| `yaml` | ISC | Allowed development dependency for structural workflow validation |
| `chrome-launcher`, `lighthouse`, `playwright`, `typescript` | Apache-2.0 | Allowed development/build dependencies |
| `wrangler` | MIT OR Apache-2.0 | Allowed development/build dependency |
| `@axe-core/playwright`, `axe-core`, `lightningcss` and native `lightningcss-*` packages | MPL-2.0 | Narrow unmodified build-tool exception; static output is scanned and Worker redistribution requires separate review |
| Optional `@img/*` native packages | LGPL-3.0-or-later and listed Apache/LGPL/MIT combinations | Optional build-only exception; binary/Worker redistribution and image delivery require separate review |

Browser audit tools are development-only and are not bundled into the published site. MPL-2.0 applies to unmodified dependency files; no MPL-licensed source files were added to this project. These exceptions are recorded in `scripts/license-policy.json`, not a blanket copyleft approval.

Direct dependencies are exactly pinned. `npm run license:validate` checks every lockfile entry and fails closed on missing or unapproved licenses; CI runs it before tests and again with `--published-output` after the build. Development-only and production-build exceptions are checked against the locked dependency graph. Dependency terms and exception scope must be rechecked before distributing tools, binaries, or covered source files.
