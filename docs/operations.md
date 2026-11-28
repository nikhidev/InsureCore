# Deployment and incident review

## Deployment workflow

Use GitHub pull requests for rating, eligibility, migration, and payout changes. Require review and passing CI before merging to a protected main branch. Use a staging environment with synthetic records. Provision a host and DNS record, configure the Compose environment with unique secrets, and set COOKIE_SECURE=1. Point Caddy at the app with INSURECORE_DOMAIN and ops/Caddyfile. Keep FastAPI, PostgreSQL and Redis private. Verify access restrictions, health, TLS, backup encryption, and approved release before public use.

For backups, export a custom PostgreSQL dump with pg_dump. Encrypt it and retain an off-host copy. Restore into a disposable database with pg_restore --exit-on-error --no-owner, compare policy and settlement counts, and spot-check the audit chain. Record timestamps and recovery duration.

## Incident drills

- **Duplicate settlement**: Compare claim ID, payout reference and audit history. Replay the same reference in a disposable environment. Expect one settlement row and one payout audit event. A different reference on a settled claim returns 409.
- **Incorrect premium**: Reproduce the submitted rating inputs, verify Decimal rounding in FastAPI, and trace the quote to the product rate. Use a reviewed correction and fixture.
- **Missing evidence**: Submit a draft without evidence and verify the completeness check returns 422. Inspect the claim audit and upload response.
- **Unauthorized evidence access**: Use a second synthetic policyholder in the API tests and confirm access returns 404. Verify the policy relationship, route checks, and download response headers.
- **Processing outage**: Check service health and correlation IDs. Inspect the environment and recover the processing service. The API returns 503 when remote calculations are configured and unavailable. A failed approval leaves the claim in review.
- **Worker failure**: Inspect the failed BullMQ job and evidence check row, fix connectivity, and retry the existing job. Confirm the expected digest independently.

The local test suite covers claim eligibility, evidence permissions, duplicate claims, concurrency, appeals and session revocation. External incidents, hosted CI, public TLS and production restore still require execution evidence.
