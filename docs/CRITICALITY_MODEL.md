# Criticality model

The implementation lives in `src/lib/criticality.ts`. Scores are deterministic for a breach record and an `asOf` timestamp. Stored records are checked against `last_updated` by `npm run data:validate`; run `npm run data:score` after changing scoring inputs.

Changes to factors or weights require the community RFC process with core-maintainer review and veto.

## Factors

### Data classes exposed: 0–30 points

The highest-scoring exposed class is used; points are not added together.

| Data class | Points |
|---|---:|
| Plain-text passwords | 30 |
| Financial or health data | 25 |
| Password hashes or government ID | 20 |
| Names | 10 |
| Addresses or phone numbers | 8 |
| Email addresses or other data | 5 |

### Credentials involved: 0–20 points

| Condition | Points |
|---|---:|
| Plain-text passwords exposed | 20 |
| Password hashes exposed | 15 |
| No password data | 0 |

### Confirmation: 0–15 points

| Strongest available evidence | Points |
|---|---:|
| Vendor source | 15 |
| Regulator source, without vendor source | 12 |
| Two distinct independent sources, without vendor/regulator | 8 |
| Otherwise | 0 |

Scoring evidence does not replace the publication policy. A published `verified` record must have a vendor source and two distinct non-vendor sources.

### Affected accounts: 0–15 points

| Estimate | Points |
|---|---:|
| More than 100 million | 15 |
| 10 million–100 million | 12 |
| 1 million–10 million | 8 |
| 100,000–1 million | 5 |
| Fewer than 100,000 | 2 |
| Unknown (`null`) | 5 |

### Time since discovery: 0–10 points

Age is calculated in whole UTC days from `date_discovered` to `asOf`; future dates are clamped to zero days.

| Age | Points |
|---|---:|
| Fewer than 7 days | 10 |
| 7–30 days | 7 |
| 31–90 days | 4 |
| More than 90 days | 1 |

### Mitigation available: 0–10 points

| Status | Points |
|---|---:|
| `none` | 10 |
| `password_change` | 5 |
| `other` | 5 |
| `vendor_remediated` | 0 |

The six factors sum to a maximum of 100.

## Labels

| Score | Label | Meaning |
|---|---|---|
| 80–100 | Critical | Immediate action required |
| 55–79 | High | Action recommended within days |
| 30–54 | Moderate | Review when convenient |
| 0–29 | Low | Informational |

Labels always include text; color is not the only indicator.

## Explanations

`applyCriticality` stores a template key and ordered reason keys. The UI translates those keys rather than assembling hardcoded English sentences. Reasons cover sensitive data, credentials, vendor/regulator confirmation, large exposure, recent discovery, available action, or limited impact.

## Retention is separate

Criticality does not determine whether a record is current. At build time, records discovered within a rolling 12-month window appear in the current overview and feeds. Older verified records remain available in the localized archive and at their detail URLs. The cutoff includes the same calendar date one year earlier and clamps leap day to February 28.
