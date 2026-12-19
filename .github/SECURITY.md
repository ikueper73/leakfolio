# Security Policy

## Supported versions

The `main` branch and the latest tagged release are supported. The current repository is a development vertical slice, not a deployed production service. Report vulnerabilities in source code, workflows, dependency configuration, and deployment configuration even when the affected feature is disabled by default.

## Report a vulnerability

**Private GitHub Security Advisory reporting is enabled for maintainers.** Use [private advisory reporting](https://github.com/ikueper73/leakfolio/security/advisories/new). **security@leakfolio.org is reserved but unmonitored**; do not send sensitive reports to that address or open a public issue for an unpatched vulnerability.

Include the affected component, reproduction steps, impact, and any suggested mitigation. Do not include subscriber data, access tokens, or unnecessary personal information.

**PGP key:** not yet published. The repository owner must add the key or fingerprint here before launch; do not assume that encrypted reporting is currently available.

## Response targets

These are response targets, not a guarantee of staffing; the security-responder rota and backup arrangements remain unappointed:

- Acknowledge receipt within **48 hours**.
- Provide an initial severity and resolution assessment within **7 days** when enough information is available.
- Communicate fix and coordinated-disclosure timelines rather than guaranteeing an unresolved fix date.
- Credit reporters in the advisory or hall of fame only with their permission.

## Good-faith research

Good-faith research is welcome. Do not access or expose user data, send unsolicited email, disrupt availability, bypass source access controls, use paid HIBP endpoints, or test beyond what is needed to demonstrate the issue. The project will not pursue legal action against good-faith research that follows this policy and applicable law.

## Fixes and advisories

Security fixes use the normal pull-request process with maintainer review and regression tests. Confirmed issues are published through GitHub Security Advisories after affected users have a reasonable opportunity to update. Dependency advisories are tracked through Dependabot and `npm audit`; high or critical audit findings fail CI.

## Owner actions before launch

- Appoint security responders and publish monitoring/backup arrangements.
- Publish a PGP key or fingerprint if encrypted email reporting will be offered.
- Verify the reserved security mailbox before publishing it as a contact.
- Add Cloudflare HSTS, HTTPS redirects, `frame-ancestors`, and other response headers that meta CSP cannot provide.
