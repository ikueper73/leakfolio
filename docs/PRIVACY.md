# Privacy and data protection

Leakfolio is designed around data minimization, purpose limitation, and privacy by default. This document describes the intended production processing; disabled development features are not represented as live processing.

## Data inventory

| Data | Location | Purpose | Retention | GDPR basis |
|---|---|---|---|---|
| Email address | AES-256-GCM-encrypted Cloudflare D1 record | Double opt-in and requested alerts | Until unsubscribe or 90 days of inactivity | Consent, Art. 6(1)(a) |
| Subscribed service/category IDs | Encrypted in the same record | Determine requested alerts | Same as email | Consent, Art. 6(1)(a) |
| Email locale | Encrypted ISO 639-1 code | Render alerts in the chosen language | Same as email | Consent and service delivery |
| Confirmation/unsubscribe tokens | Only SHA-256 hashes in D1 | Confirm or delete a subscription | Pending tokens expire after 24 hours; confirmed records follow subscription retention | Consent and security |
| Rate-limit identifiers | Keyed HMAC-SHA-256 blind indexes | Abuse prevention | Fixed windows; old windows deleted after two days | Legitimate interest, Art. 6(1)(f) |
| UI language | Browser `localStorage` key `leakfolio.locale` | Remember language choice | Until browser data is cleared | Never sent as a profile |
| Service/category/dismissed preferences | Browser `localStorage` key `leakfolio.preferences.v1` | Personalize the overview | Until browser data is cleared | Never leaves the device by default |
| CDN/access logs | Provider logs | Security and abuse prevention | Target: 7 days; provider configuration must be verified | Legitimate interest, Art. 6(1)(f) |
| Public breach records | Git repository and static CDN | Core public service | Public record; rolling overview plus archive | Not personal data |

The browser subscription form does not write the email address to local storage. No analytics, advertising, tracking pixels, account profiles, or social graphs are permitted.

## Storage and access controls

Subscription JSON is encrypted with AES-256-GCM and a random nonce per write. A separate HMAC-SHA-256 key creates blind indexes, so raw email addresses and IP addresses are not database keys. Encryption and index keys must be independent, backed up securely, and access-logged. Loss of either key requires a planned migration; rotation is not automatic.

Confirmation and unsubscribe tokens are random 256-bit values; only hashes are stored. D1 transactions make token consumption atomic. Confirmation and unsubscribe use a GET preview followed by POST so mail scanners and link prefetchers do not mutate subscriptions.

## Providers and international transfers

The intended providers are Cloudflare for static hosting, Workers and D1, and Mailchannels for email delivery. Provider regions, subprocessors, retention settings, access logs, and international-transfer safeguards must be reviewed before launch. Data processing agreements and a verified sender domain are required where applicable. No other third-party email or analytics tooling may be added without a new privacy review.

## Rights and contact

Subscribers can unsubscribe with one click. Users may request access, correction, deletion, restriction, objection, or portability where applicable by writing to **privacy@leakfolio.org**. Requests are answered within one month (Art. 12(3) GDPR), and data is only sent to the email address it concerns. A data protection officer is not required, because the core activities are neither large-scale systematic monitoring nor large-scale processing of special-category data (Art. 37). The mailbox must stay monitored, with cover for absences.

## Required before launch

Legal and privacy review of this document and the localized privacy page was completed on 19 December 2026. A DPIA is not required (Art. 35): screening against the EDPB criteria (WP248) found at most one criterion, because health-sector subscriptions might allow inferences about health. Reassess before large-scale operation, a new personal-data field, provider, or alert channel such as browser push, and before breach-alert dispatch. The items below remain open.

- Add the controller's legal name and postal address to the privacy page (Art. 13(1)(a)).
- Complete the localized privacy page: legal bases, processors (Cloudflare, MailChannels) and transfers, the full list of rights including withdrawal of consent and the right to complain to a supervisory authority, rate-limit and log retention, and that category IDs are stored. Remove the reference to a preferences export until it exists.
- Add a short consent statement with a privacy-page link at the signup form.
- Document the rights-request procedure and add owner-only lookup, export, and deletion tooling (by blind index).
- Add a daily per-address cap on confirmation emails; the hourly limit alone allows up to 72 per day to one address.
- Enable MFA on Cloudflare, GitHub, the domain registrar, and the privacy@ and security@ mailboxes; use least-privilege API tokens.
- Create the record of processing activities (Art. 30) from the inventory above, and document a personal-data-breach procedure (Art. 33/34).
- Verify provider DPAs, regions, log retention, encryption-key custody, and deletion jobs.
- Test unsubscribe, deletion, 90-day purging, and breach-alert `markActive()` behavior in production.
- Record any new processing in this inventory before implementation.
