# Project governance

Leakfolio is privacy-first and community-scrutinable. Governance must preserve that purpose: no advertising, tracking, engagement dark patterns, sale of breach data, or secondary use of subscription data.

## Roles and appointments

Roles are recorded in `.github/teams.json` and `locales/reviewers.json`. Empty rosters mean **not yet appointed**, not that review may be skipped. Listing a GitHub username does not grant repository permissions; the owner must configure the corresponding teams and branch rules. `ikueper73` is the sole current appointee in every active role; see the sole-maintainer period below.

| Role | Responsibility | Current status |
|---|---|---|
| Core maintainers | Code review, releases, roadmap, RFC decisions and documented veto | `ikueper73` (sole current maintainer; no backup) |
| Breach curators | Source verification, corrections, disputes, retractions | `ikueper73` (sole current curator; may approve own changes during the sole-maintainer period) |
| Translation reviewers | Language-quality approval for their designated locales | `ikueper73` (sole current reviewer for EN/DE/FR/ES; future locales unassigned) |
| Security responders | Private triage, coordinated fixes and advisories | `ikueper73` (sole current responder; monitored mailbox, backup rota, and PGP key not configured) |

### Sole-maintainer period

Owner decision, 19 December 2026: while `ikueper73` is the only maintainer, the independent-review rules below are suspended for that maintainer's own changes. `ikueper73` may author, review, and merge code, breach-data, translation, and governance changes alone, and records the self-review in the pull request.

Everything else still applies: pull requests to `main`, passing CI, vendor confirmation and two distinct non-vendor sources for published breach records, the license and audit gates, and the RFC process for criticality changes. Contributions from anyone else still need review by `ikueper73`. The two-person rules take effect again as soon as a second maintainer or curator is appointed.

## Decision rules

### Code and CI

Code, workflow, and dependency changes use pull requests with at least one core-maintainer approval and passing CI. Dependency license exceptions require a documented reason in `scripts/license-policy.json`; unknown licenses fail closed. High or critical `npm audit` findings block merging.

### Breach data

Every change under `data/breaches/` requires direct HTTPS evidence and approval by a second qualified curator who did not author the change (suspended during the sole-maintainer period). Verified records require vendor confirmation and two distinct non-vendor sources. Pending, disputed, and retracted records are not presented as verified. Disputes are labeled rather than silently erased, and retractions update the record and notify affected subscribers when alerts are implemented.

Curators must record uncertainty, source discrepancies, and retraction handling in the pull request. Automated schema validation never replaces human source review.

### Translations

`locales/en.json` is the source of truth. Each changed locale requires approval from a designated reviewer for that locale, and translators cannot be the sole reviewer of their own work (suspended for `ikueper73` during the sole-maintainer period). `locales/status.json` may not mark a locale reviewed while its reviewer roster is empty; CI checks this invariant. Launch DE/FR/ES review is recorded for `ikueper73`, who is the sole current reviewer for EN/DE/FR/ES; English remains the source locale. Future updates and locales require designated review.

### Criticality and other RFCs

Changes to scoring factors, weights, labels, or explanation semantics require the public process in `docs/RFC/README.md`. The RFC must explain user impact, alternatives, privacy/abuse considerations, tests, and documentation. Core maintainers review the result and may veto a change with a written rationale to prevent opaque or manipulated ratings.

## Repository enforcement status

Verified in GitHub:

1. `main` requires pull requests and passing, up-to-date `verify (22.23.4)`, `verify (22)`, and `verify (24)` checks (one per CI Node.js version), including for administrators. Linear history is required; force pushes and branch deletion are disabled.
2. The approval count is zero because GitHub does not allow the sole owner to approve their own pull requests. During the sole-maintainer period, self-review recorded in the pull request satisfies the review rules. Role-specific technical enforcement requires additional reviewers.
3. Dependabot alerts and security updates are enabled, as is private vulnerability reporting.
4. Workflow defaults are read-only and cannot approve pull requests. CI Actions use full commit SHAs, and repository-wide SHA pinning is required.

## Owner actions still required

1. When available, appoint a second qualified curator (this ends the sole-maintainer period), backup security and conduct responders, and reviewers for future locales; record their GitHub usernames in the roster files.
2. Configure CODEOWNERS or rulesets, team permissions, and approval quotas for code, `data/breaches/**`, and locale changes. Require two distinct curator approvals for breach data and designated-reviewer approval for translations when those reviewers are available.
3. Publish monitored team, security, and conduct contacts plus the security PGP key before launch. The privacy contact is privacy@leakfolio.org.
4. Restrict production environments and review production workflow permissions before deployment.

## Meetings and records

Material decisions are recorded in pull requests, RFCs, or `ROADMAP.md`, not only in private chat. Conflict-of-interest disclosures and moderation actions are handled privately with only the necessary outcome published. The code of conduct applies to every project space.
