# Threat model

## Assets and trust boundaries

| Asset | Boundary | Primary protections |
|---|---|---|
| Subscriber email and preferences | Browser → Worker → encrypted D1 → Mailchannels | Minimization, double opt-in, AES-GCM, separate HMAC indexes, retention |
| Confirmation/unsubscribe tokens | Email client → Worker → D1 | Random 256-bit tokens, hashes only, atomic consumption, GET preview plus POST |
| Published breach facts | Sources → curation PR → Git → static build → CDN | Vendor plus independent evidence, curator review (two-person once a second curator is appointed), schema/score validation |
| Criticality model | RFC → maintainer review → source and tests | Public weights, deterministic tests, documented veto |
| Browser preferences | Same-origin static JS → localStorage | No account, no server profile, no email in local storage |
| CI and dependencies | Contributors → pull request → Actions → npm registry | Protected `main`, read-only token, SHA-pinned Actions, locked installs, license/audit gates, Dependabot |
| Localized pages | Static locale URL → ClientRouter fetch/DOM swap | Same-origin URLs, static text, external scripts, CSP, axe/browser checks |

## Threats and mitigations

| Threat | Impact | Mitigation | Residual action |
|---|---|---|---|
| Subscription list disclosure | Reveals services used by identifiable people | Encryption, separate keys, blind indexes, minimal retention, access logging | Verify key custody, D1 access and provider DPAs |
| Mail scanner confirms or deletes | Subscription created or removed without user intent | Localized GET preview; mutation only through POST; RFC 8058 one-click POST | Test real mailbox scanners before launch |
| Email enumeration | Attacker learns subscription status | Generic responses, double opt-in, rate limits | Test production responses and provider logs |
| Token theft or replay | Unauthorized confirmation/unsubscribe | 24-hour expiry, hashed storage, atomic single use | Monitor and rotate keys if exposure occurs |
| Fake or manipulated breach report | Misinformation and reputational harm | Vendor confirmation, two independent sources, curator review, disputes/retractions | Recheck sources and appoint curators |
| Malicious locale/data string | XSS or deceptive guidance | Static text rendering, no user HTML, external scripts and CSP | Preserve escaping in ClientRouter swaps |
| Cross-origin script or inline script | Script execution and data access | `script-src 'self'`, parser-based build checks, local asset validation | Add response headers including `frame-ancestors` |
| Dependency supply-chain attack | Build or runtime compromise | Lockfile, exact direct versions, license allowlist, audit gate, Dependabot, mandatory Action SHA pinning | Review Action updates and optional native binary provenance |
| Malicious CI change | Token or source exfiltration | Read-only default token, required review, no deployment secrets in PR CI | Restrict workflows and production environments |
| Source scraping ban or retraction | Pipeline loss or stale information | Official keyless endpoints, candidates only, source review, archive corrections | Diversify sources and document terms |
| DDoS or abuse | Unavailability and email cost | CDN, static-first pages, trusted-IP rate limits, disabled delivery by default | Verify Cloudflare limits and alerting |
| Encryption/index key loss | Unreadable subscriptions or failed deletion | Independent secure backups and documented migration | Test backup/restore; rotation remains manual |
| Privacy-purpose drift | Unlawful secondary use and loss of trust | Purpose limitation in governance and privacy review | Reject analytics, ads, data sales and new profiling |

## Review triggers

Review this model when adding a data source, alert channel, personal-data field, third-party provider, CI permission, deployment region, or client-side rendering path. Record material changes in the pull request and update `docs/PRIVACY.md` where processing changes.

## Known limitations

Meta CSP cannot provide `frame-ancestors`, HSTS, or HTTPS redirects. Production log retention is a target until Cloudflare configuration is verified. Lighthouse uses a local server with simulated 3G rather than measuring the real CDN. Automated checks do not replace manual accessibility, source, legal, or security review.
