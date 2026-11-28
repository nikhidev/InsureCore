# Architecture and data model

```mermaid
flowchart LR
  Browser --> Next["Next.js App Router"]
  Next --> Express["Express API and session policy"]
  Express --> PostgreSQL
  Express --> FastAPI["FastAPI premium, benefit and reporting"]
  PostgreSQL --> Worker["Evidence checksum worker"]
  Worker <--> Redis["Redis / BullMQ"]
```

```mermaid
erDiagram
  ACCOUNTS ||--o{ SESSIONS : owns
  ACCOUNTS ||--o{ QUOTES : requests
  ACCOUNTS ||--o{ POLICIES : holds
  PRODUCTS ||--o{ QUOTES : rates
  PRODUCTS ||--o{ POLICIES : covers
  QUOTES o|--o| POLICIES : issues
  POLICIES ||--o{ CHANGES : records
  POLICIES ||--o{ CLAIMS : supports
  CLAIMS ||--o{ EVIDENCE : includes
  CLAIMS ||--o| SETTLEMENTS : pays
  ACCOUNTS ||--o{ AUDIT : performs
```

```mermaid
sequenceDiagram
  Holder->>API: Start claim for covered incident
  API->>DB: Check active dates, cause and ownership
  Holder->>API: Upload evidence and submit
  Officer->>API: Assign and record decision
  API->>DB: Lock claim and validate transition
  API->>FastAPI: Calculate approved benefit in paise
  API->>DB: Commit decision and audit record
  Finance->>API: Settle with reference
  API->>DB: Lock claim and record one settlement and audit event
```

Express owns all authoritative records. FastAPI receives fixed-size inputs with no identity or evidence. A synthetic benefit equals the covered loss capped by the policy limit less the deductible, floored at zero. A policy covers its start date and excludes its end date. Claims outside coverage, future incidents, and causes other than the insured peril are rejected. Policy issue and claim changes use row locks. The settlement row is unique per claim and the reference is globally unique. The same reference can be replayed safely.

Database-backed evidence keeps ownership and audit behavior in one transaction. Uploads require canonical base64 and valid UTF-8, and downloads use an attachment response. The worker saves one digest per file and Redis replay cannot create duplicate checks. Checksums measure integrity and are supplemental to synchronous text validation.
