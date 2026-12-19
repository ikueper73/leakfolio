# Request for Comments process

RFCs govern changes to the criticality model and other decisions that affect user safety, privacy, or public trust.

## When an RFC is required

- Scoring factors, weights, thresholds, labels, or explanation semantics.
- Verification policy or the meaning of verified/disputed/retracted states.
- New personal-data processing, alert channels, or secondary purposes.
- Governance changes that alter maintainer review or veto rights.

Routine bug fixes with no policy change do not require an RFC.

## Process

1. Open a public issue using the **Criticality / governance RFC** template. State the problem, proposal, alternatives, user impact, privacy/abuse considerations, tests, and documentation changes.
2. Allow interested users, curators, translators, and maintainers to comment. Record the intended decision date in the RFC rather than claiming consensus from silence.
3. Publish a prototype and regression tests when behavior changes. Update `docs/CRITICALITY_MODEL.md` and localized strings where applicable.
4. Core maintainers document acceptance, rejection, or a veto with rationale. A veto must protect users from opaque, manipulated, or unsafe outcomes and may not be used to hide a conflict of interest.
5. Merge only after required reviews and CI pass. Record the decision and model version in this index and `ROADMAP.md`.

Urgent security fixes may use a temporary maintainer-approved mitigation, followed promptly by a retroactive RFC and tests.

## Index

| RFC | Subject | Status |
|---|---|---|
| None yet | The current criticality model is the initial maintainer-published baseline, not a community-approved v2 | Baseline |

Use `TEMPLATE.md` for the written RFC and `.github/ISSUE_TEMPLATE/criticality-rfc.yml` for the public proposal.
