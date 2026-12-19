# Translation guide

## Principles

Use calm, clear, non-alarmist language for readers who may not be security specialists. Explain what happened and what the reader can do without jargon, fear, or engagement pressure. Service and vendor names remain untranslated.

`locales/en.json` is the source of truth. Every locale must have exactly the same leaf keys, non-empty values, and identical `{{placeholder}}` names. Do not translate placeholders, URLs, ISO locale codes, or data-class identifiers.

## Contribution workflow

1. Copy `locales/en.json` to `locales/xx.json` for a new language, or edit the relevant existing locale.
2. Translate values only. Preserve keys, placeholders, punctuation needed for interpolation, and the calm tone.
3. Check the result with `npm test` and `npm run data:validate` when a local environment is available. GitHub web editing is sufficient for the contribution itself.
4. Open a pull request using the translation template. Explain terminology choices and anything uncertain.
5. A designated reviewer for that locale reviews the diff. Translators cannot be the sole reviewer of their own work, except `ikueper73` during the sole-maintainer period in `docs/GOVERNANCE.md`.
6. After approval, update `locales/reviewers.json` and `locales/status.json` together. CI rejects a reviewed status with an empty reviewer roster.

No application code change is required to add a language’s strings. Routing and locale lists still require a maintainer-reviewed code change before a new locale can be published.

## Style and terminology

- Prefer direct, short sentences and descriptive link text.
- Do not claim that a user is definitely affected when exposure is only possible.
- Distinguish verified facts, estimates, uncertainty, disputes, and retractions.
- Keep criticality labels consistent with `docs/CRITICALITY_MODEL.md`; color never replaces text.
- Recommended actions must be specific and proportionate. Do not promise that changing a password removes every risk.
- Preserve formal/informal address conventions chosen by each language’s reviewer and apply them consistently.

## Review records

Reviewer usernames and current assignments live in `locales/reviewers.json`. Empty arrays mean the locale is not yet assigned. `ikueper73` is the sole current reviewer for EN/DE/FR/ES; English remains the source locale. Launch German, French, and Spanish strings completed community review by `ikueper73`. Future updates require designated review; do not mark them reviewed merely because automated key checks pass.

See `locales/README.md` for the short contributor checklist and `docs/GOVERNANCE.md` for appointment and approval rules.
