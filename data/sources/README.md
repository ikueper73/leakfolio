# Source governance

`sources.json` is the machine-readable allowlist for ingestion adapters. Only official, public endpoints with reviewed terms may be enabled. Ingestion always writes pending candidates to the ignored `data/candidates/` directory; it never publishes directly.

## Approved development sources

- **HIBP breach catalogue:** keyless `GET /api/v3/breaches` only, CC BY 4.0 with visible attribution and a link to haveibeenpwned.com. Paid account/domain endpoints and scraping are prohibited.
- **CISA KEV:** official JSON feed, CC0 1.0. Third-party links retain their terms; CISA logos or seals must not imply endorsement.

## Adding or changing a source

1. Record the official endpoint, update frequency, format, rate limits, license, attribution, and robots/access rules in `sources.json` and the pull request.
2. Verify terms against the source's official documentation, not only third-party summaries.
3. Explain normalization, deduplication, verification evidence, and failure behavior. New output remains pending until curator review.
4. Add adapter fixtures and tests for malformed data, retractions, and rate limiting where applicable.
5. Obtain core-maintainer and curator approval. A source's popularity does not override license or verification requirements.

## Ongoing review

Recheck terms, endpoint health, attribution, and record facts at least before each launch and after material source changes. Source reputation scoring is a Phase 3 proposal and must not silently reduce the vendor-confirmation requirement. Remove or disable a source when its terms or reliability no longer meet project policy.
