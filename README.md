# InsureCore

InsureCore is a synthetic insurance workspace for quotes, policy servicing, evidence review, appeals and simulated settlement.

![InsureCore policyholder overview](docs/images/overview.png)

## Run locally

Use Node.js 20.9+ with npm. From the repository root:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [InsureCore](http://127.0.0.1:4386/). The local application uses embedded PostgreSQL (PGlite) and stores data in `.data/insurecore`. Set `INSURECORE_EPHEMERAL=1` for an in-memory instance. The PostgreSQL schema is applied at startup and seeds synthetic accounts, three products and a Home Protect policy.

1. Sign in as **Policyholder**, open **Policies** and start a claim on **Home Protect**.
2. Use today's UTC date, select **Indoor water damage**, claim ₹12,000 and enter a short description.
3. Upload a fictional UTF-8 `.txt` file and submit the claim.
4. Switch to **Claims officer**, open the claim, assign it to yourself and approve it with a note.
5. Switch to **Finance officer** and record a simulated settlement of ₹7,000. Use **Administrator** to review the audit history.
6. For the quote flow, switch to **Agent**, request a quote, then sign in as **Underwriter** and issue it.

The demo lets you select fictional accounts without passwords and binds to loopback. Set `DEMO_MODE=0` and populate `ACCOUNT_PASSWORDS` for password-based sign-in. Sessions use an HTTP-only cookie backed by hashed tokens, with refresh rotation and revocation. Evidence currently accepts UTF-8 text up to 500 KB and is downloadable only by the policyholder or authorized review staff.

## Services and tests

Copy [.env.example](.env.example) to `.env` and set unique private values before starting Compose.

```bash
docker compose up --build -d
docker compose ps
npm test
npm run build
python -m pip install -r services/processing/requirements.txt
python -m pytest -q services/processing
npx playwright install chromium
npm run test:e2e
```

Set `TEST_DATABASE_URL` to a fresh, disposable PostgreSQL 16+ database for native API integration checks. The browser suite exercises an isolated app on port 4390. Use `BROWSER_CHANNEL=msedge` when running against Edge on Windows. Set `DATABASE_URL`, `PROCESSING_URL`, and `SERVICE_KEY` for the independent PostgreSQL and FastAPI services. Quote and claim amounts use INR paise. See [architecture](docs/architecture.md), [operations](docs/operations.md), [OpenAPI](docs/openapi.json), and the [Postman collection](docs/insurecore.postman_collection.json).

## Current limits

Payments and identity are synthetic. The document worker calculates evidence checksums through BullMQ and PostgreSQL. The local preview stores evidence directly in the database. External payment webhooks, identity providers, object storage and email/SMS are pending. Endorsements record a note, and renewals extend eligible dates. The local review does not establish production readiness. Docker runtime, public HTTPS, cloud backups, and hosted CI/CD require separate evidence.
