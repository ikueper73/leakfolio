## Summary

Explain the change and link the relevant issue or RFC.

## Change type

- [ ] Code or CI
- [ ] Breach data
- [ ] Translation
- [ ] Dependency or license policy
- [ ] Governance or documentation

## Verification

- [ ] `npm test`
- [ ] `npm run check`
- [ ] `npx tsc --noEmit`
- [ ] `npm run license:validate`
- [ ] `npm run governance:validate`
- [ ] `npm run build`
- [ ] `npm run license:validate -- --published-output`
- [ ] `npm run audit:frontend` for frontend changes (after `npx playwright install chromium`)

Describe any check not run and why. Do not include secrets, subscriber data, or unnecessary personal information.

## Review requirements

- **Code/CI:** core-maintainer approval and passing CI.
- **Breach data:** vendor URL, two distinct non-vendor URLs, uncertainty, and curator review (a second curator who did not author the change once one is appointed; until then, record the maintainer's self-review here).
- **Translation:** designated locale reviewer; update `locales/reviewers.json` and `status.json` together after approval.
- **Criticality/governance:** public RFC link, decision record, tests, and documentation.
- **Dependencies:** license outcome and `npm audit` result; explain every new policy exception.

## Privacy and security

- [ ] No analytics, advertising, tracking, account profiling, or new personal-data collection was added.
- [ ] Privacy/threat documents were updated if processing or trust boundaries changed.
- [ ] No deployment, production database change, or real email was performed by this PR.

## Additional context

Add screenshots, accessibility notes, source discrepancies, rollout/rollback notes, or follow-up owner actions here.
