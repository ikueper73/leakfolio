# Translations

`en.json` is the source of truth. Every locale must contain exactly the same leaf keys and preserve placeholders such as `{{service}}` and `{{count}}`.

Current status: English is the source; German, French, and Spanish are machine-translated and **pending community review**. See `status.json`. Do not mark the Phase 1 translation acceptance criterion complete until that review is finished.

From Phase 3 onward, contributors can add or improve languages by copying `en.json`, translating the values, and opening a pull request. No code changes or local development environment are required. Per-language reviewers approve translation PRs, and CI checks for missing, extra, empty, or placeholder-incompatible strings.

Style requirements:

- Calm, clear, non-alarmist language.
- Explain actions rather than using security jargon.
- Keep service and vendor names untranslated.
- Preserve meaning, tone, and every placeholder.

See `docs/TRANSLATION_GUIDE.md` for the full workflow and style guide. Reviewer assignments are recorded in `reviewers.json`; empty arrays mean no reviewer is appointed. Update `reviewers.json` and `status.json` together after approval—CI rejects a reviewed status with no designated reviewer.
