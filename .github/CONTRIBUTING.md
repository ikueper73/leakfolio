# Contributing to Leakfolio

Thank you for helping improve public breach awareness without compromising privacy. By participating, you agree to the [Code of Conduct](CODE_OF_CONDUCT.md) and the purpose limits in `docs/GOVERNANCE.md`.

## Development checks

Use Node.js 22.23.4 or newer and npm 9.6.5 or newer. Keep `@types/node` on the oldest supported Node.js major; see the Node.js version policy in `README.md`. Optional native build bindings are required by Astro; do not use `npm ci --omit=optional`.

```sh
npm ci
npm test
npm run check
npx tsc --noEmit
npm run license:validate
npm run governance:validate
npm audit --audit-level=high
npm run build
npm run license:validate -- --published-output
```

For frontend changes, also run:

```sh
npx playwright install chromium
npm run audit:frontend
```

Keep direct dependencies exactly pinned and license-compatible. Unknown licenses fail closed; every exception needs a reviewed entry in `scripts/license-policy.json`. Do not add analytics, advertising, tracking, accounts, new personal-data collection, or production secrets.

## Pull requests and reviews

Use `.github/PULL_REQUEST_TEMPLATE.md` and link the relevant issue or RFC. Code and CI changes require core-maintainer review; `ikueper73` is the sole current maintainer. Appointments and repository enforcement are tracked in `docs/GOVERNANCE.md`; an empty roster means review is still required, not waived. While `ikueper73` is the only maintainer, they may review and merge their own changes; see the sole-maintainer period in `docs/GOVERNANCE.md`.

## Breach-data contributions

1. Keep fetched, unreviewed output in `data/candidates/`; it is ignored by Git.
2. Propose published records as JSON files in `data/breaches/` with direct HTTPS source URLs.
3. Include at least one vendor confirmation and two distinct non-vendor sources for `verified` records.
4. Ensure sources support the service, timeline, exposed data classes, and affected-account estimate.
5. Run `npm run data:score` and `npm run data:validate` and explain uncertainty or discrepancies.
6. Obtain curator approval. Once a second curator is appointed, approval must come from a curator who did not author the change; see the sole-maintainer period in `docs/GOVERNANCE.md`.

Disputed records are labeled rather than silently removed. Corrections and retractions preserve history and must not remain labeled verified. Do not use paid HIBP endpoints, scraping, or access-control bypasses. See `data/breaches/README.md` and `data/sources/README.md`.

## Translation contributions

Launch DE/FR/ES strings completed community review by designated reviewer `ikueper73`, who is the sole current reviewer for EN/DE/FR/ES; English remains the source locale. Follow `docs/TRANSLATION_GUIDE.md` and `locales/README.md` for future updates. Preserve every key and `{{placeholder}}`, keep service/vendor names untranslated, and use a calm non-alarmist tone.

A designated locale reviewer must approve the change; translators cannot be sole reviewers of their own work, except `ikueper73` during the sole-maintainer period (see `docs/GOVERNANCE.md`). Update `locales/reviewers.json` and `locales/status.json` together after approval. CI rejects reviewed status with an empty reviewer roster.

## Criticality and governance changes

Scoring, verification, privacy, and governance policy changes require the public process in `docs/RFC/README.md`. Include user impact, alternatives, abuse considerations, regression tests, and documentation. Core maintainers review the RFC and may veto with a written user-protection rationale.

## Security reports

Follow `.github/SECURITY.md` and use the enabled private GitHub Security Advisory reporting channel. `security@leakfolio.org` is reserved but unmonitored; do not send sensitive reports to that address or open a public issue. Good-faith research is welcome; do not test against user data, send unsolicited email, disrupt the service, or bypass source controls.
