# Cryptographic inventory

The inventory tracks where cryptography is used and how far each use has moved
toward post-quantum migration. It stores metadata only. Never enter keys,
secrets, credentials, or certificate private material.

## Scope model

Every inventory belongs to a workspace (a "protocol study" in the UI). A
workspace can represent a system, a team, or a whole organization. The server
stores workspaces in `.data/workspaces.json` by default; set `WORKSPACE_FILE` to
use another path. This is single-installation storage, not accounts or cloud
collaboration.

Limits: 200 workspaces per installation and 2,000 inventory records per
workspace. The API returns `409` with `PROJECT_LIMIT_REACHED` or
`ASSET_LIMIT_REACHED` when a limit is hit.

## Record fields

| Field | Values | Notes |
| --- | --- | --- |
| `system` | 1–160 characters | The service or system using cryptography |
| `owner` | 0–120 characters | Team or role responsible |
| `algorithm` | 1–120 characters | For example `RSA-2048`, `ECDSA P-256` |
| `protocol` | 0–120 characters | For example `TLS 1.3`, `SSH`, `IPsec` |
| `assetType` | TLS certificate, VPN, SSH, Code signing, PKI, Stored data, Other | Where the use lives |
| `dataSensitivity` | Public, Internal, Confidential, Restricted | Highest data classification |
| `longLivedData` | boolean | Harvest-now-decrypt-later exposure |
| `migrationStatus` | Unknown, Not started, Assessing, Planned, In progress, Migrated, Exception | Planning state |
| `targetStandard` | Undecided, ML-KEM (FIPS 203), ML-DSA (FIPS 204), SLH-DSA (FIPS 205), Hybrid / vendor-defined | Intended replacement |
| `targetDate` | `YYYY-MM-DD` or empty | Planned completion |
| `notes` | 0–2,000 characters | Assumptions and follow-ups; metadata only |

Records also carry server-managed `id`, `createdAt`, and `updatedAt` values.

## API

All paths are under `/api/v1`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/workspaces` | List scopes with their runs and inventory |
| `POST` | `/workspaces` | Create a scope (`name`, `seed`, `notes`) |
| `DELETE` | `/workspaces/:id` | Delete a scope |
| `GET` | `/workspaces/:id/assets` | List records; accepts the query parameters below |
| `POST` | `/workspaces/:id/assets` | Add a record |
| `PATCH` | `/workspaces/:id/assets/:assetId` | Update any subset of fields |
| `DELETE` | `/workspaces/:id/assets/:assetId` | Remove a record |
| `GET` | `/workspaces/:id/inventory/report` | Readiness summary |
| `GET` | `/workspaces/:id/inventory/export` | CSV of the filtered view |
| `GET` | `/workspaces/:id/inventory/roadmap` | Five-phase migration roadmap |
| `GET` | `/workspaces/:id/inventory/roadmap/export` | Board-ready Markdown summary |

List and export queries accept `q` (free text over system, owner, algorithm,
protocol, target standard, and notes), `assetType`, `dataSensitivity`,
`migrationStatus`, `targetStandard`, and `sort` (`system`, `updated`, or
`attention`). Unknown enum values return `400 VALIDATION_ERROR`.

## Attention heuristic

Each record gets a transparent 0–100 score. It is a review-ordering aid, not a
risk rating or an estimate of exploitability.

| Factor | Points |
| --- | --- |
| Algorithm label matches a familiar classical public-key family (`RSA`, `ECDSA`, `ECDH`, `DSA`, `Diffie-Hellman`, `elliptic`, `Ed25519`) | 35 |
| Data sensitivity Restricted / Confidential / Internal | 20 / 15 / 5 |
| Long-lived data flag | 25 |
| Migration status Unknown or Not started / Assessing | 15 / 8 |
| Target standard Undecided | 5 |

The score is capped at 100. Bands: `low` below 20, `medium` below 45, `high`
below 70, and `critical` from 70.

## Readiness report

`GET /workspaces/:id/inventory/report` returns:

- `readinessPercent` — mean migration-progress weight: Migrated 100, In
  progress 70, Planned 40, Exception 25, Assessing 15, all other statuses 0.
- `averageAttentionScore` — mean of the per-record heuristic scores.
- `byMigrationStatus`, `byTargetStandard`, `byDataSensitivity` — counts per value.
- `longLivedCount`, `migratedCount`, `inProgressCount`, `notStartedCount` —
  where `inProgressCount` covers Planned and In progress, and `notStartedCount`
  covers Unknown and Not started.
- `overdueCount` and `dueSoonCount` — target dates before `asOf`, or within the
  next 90 days. Migrated and Exception records are excluded.
- `attention` — the five highest-scoring records with their factors.
- `asOf` — the UTC date used for target-date comparisons.

The percentage is a planning signal only. It says nothing about whether a
chosen target algorithm, protocol, or library is secure or interoperable.

## Migration roadmap

`GET /workspaces/:id/inventory/roadmap` sequences the same records into five
phases. The phase of a record is derived from its migration status:

| Status | Phase |
| --- | --- |
| Unknown, Not started | Discover and inventory |
| Assessing | Assess and target |
| Planned | Plan and sequence |
| In progress | Migrate and deploy |
| Migrated, Exception | Verify and retire |

Each phase returns its goal, exit criteria, asset count, share, overdue and
long-lived counts, and its assets ordered by the attention heuristic. Every
asset carries flags: `No owner`, `Target undecided`, `No target date`,
`Target date overdue`, `Long-lived data`, `Exception - accepted risk needs
review`, `Migrated - verify and retire the legacy path`, and
`Classical public-key family`.

The roadmap also returns a `snapshot` (readiness, migrated/in-progress/not
started, exceptions, overdue and due-soon, long-lived not migrated, undecided
targets) and up to five `nextActions` generated from those counts. It is a
review sequence, not a compliance plan: the `caveat` field says so and is shown
in the app and the exported document.

## Board-ready summary

`GET /workspaces/:id/inventory/roadmap/export` downloads a Markdown document
(`migration-summary-YYYY-MM-DD.md`) with the snapshot, a phase table, the assets
per phase (first ten, with flags), the attention queue, the recommended next
actions and the limits of the document. It is generated from the same functions
as the screen, so the document cannot disagree with the app. Markdown table
cells escape `|` and newlines.

## CSV export

The export includes the fields above plus the heuristic score and factors.
Cells containing commas, quotes, or newlines are quoted with doubled quotes,
and values that start with `=`, `+`, `-`, or `@` are prefixed with an apostrophe
to neutralise spreadsheet formula injection. The header is stable:

```
System,Owner,Algorithm,Protocol,Asset type,Data sensitivity,Long-lived data,Migration status,Target standard,Target date,Attention score,Attention factors,Notes,Updated at
```

## What this is not

The inventory does not discover cryptography in your code or network, does not
validate algorithms or certificate chains, and does not determine compliance.
Migration decisions need protocol, implementation, interoperability, vendor,
and risk review against current NIST guidance.
