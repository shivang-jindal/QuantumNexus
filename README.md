# QuantumNexus

> **Post-quantum cryptography migration inventory and readiness workbench.**

[![CI](https://github.com/shivang-jindal/QuantumNexus/actions/workflows/ci.yml/badge.svg)](https://github.com/shivang-jindal/QuantumNexus/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-61dafb)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4-lightgrey)](https://expressjs.com/)
[![Vite](https://img.shields.io/badge/Vite-6-646cff)](https://vite.dev/)

---

## What it is

QuantumNexus is a deterministic quantum-network twin you can browse, compare,
and stress-test. Every node is a pure function of its seed: key rate, fidelity,
QBER, reach, entanglement rate, and failover all derive from the same 32-bit
value. Share the seed and anyone reconstructs the same quantum network.

The repository is a complete open-source product:

- **Client** — React 18, Vite 6, TypeScript, Tailwind v4, React Router, TanStack Query
- **Server** — Express 4, Zod-validated API, structured logging, security middleware
- **Shared** — one Zod schema and constant catalogue for runtime and types
- **Engine** — pure functions, no database required, fully reproducible

## Quantum protocol studies

QuantumNexus supports exploratory quantum-network and protocol planning. Create a named study with a seed and explicit assumptions, run a link or security scenario using that seed, and retain/export its model report. The catalogue and outputs are illustrative simulations; they are not live device measurements, cryptographic security proofs, or deployment advice. Studies are stored in `.data/workspaces.json` (override with `WORKSPACE_FILE`) on the server installation. Saving requires sign-in (Google only) and each study is scoped to the account that created it; the file is still single-installation storage, not cloud collaboration.

## Sign-in and saved data

Google is the only sign-in method: the browser obtains a Firebase ID token
from a Google popup, and the API verifies it against Google's published keys
(signature, audience, issuer, `google.com` provider, verified email) before
creating or linking an account. Sessions are opaque random tokens in an
HTTP-only cookie; only their SHA-256 hashes are stored.

This is a public simulator, so **the simulator is not gated**. Overview,
catalogue, simulation, the NIST intelligence feed, assistant and share links
work anonymously. Saved projects and their cryptographic inventories require
an account, and another account gets a 404 for a project it does not own,
never a peek. Accounts and sessions live in `.data/auth.json` next to the
workspace file (override with `AUTH_FILE`), which keeps the repo's
no-database architecture intact.

Configure the Firebase project id on the API (`FIREBASE_PROJECT_ID`) and the
public web config for the client (`VITE_FIREBASE_*`). Without them the Google
button is disabled with an honest note instead of failing after a click.

---

## Current implementation and limits

The Cryptographic Inventory records systems, owners, algorithms, protocols, sensitivity, long-lived-data flags, migration status, target standards, and dates in a local workspace. It stores metadata only: never enter keys, secrets, credentials, or private certificate material. Inventory records can be edited, searched, filtered, sorted, and exported as JSON or spreadsheet-safe CSV; a server-computed readiness report summarises migration status, long-lived data, overdue targets, and a heuristic attention queue. The standards references cover NIST FIPS 203 ML-KEM, FIPS 204 ML-DSA, and FIPS 205 SLH-DSA. Inventory completion and the readiness percentage do not prove compliance, cryptographic safety, or migration readiness. The quantum network catalogue and scenario simulator remain illustrative and are not hardware measurements or security proofs. See [docs/inventory.md](docs/inventory.md) for the workflow, heuristics, and limits.

Some sections below describe the original product vision and aspirational capabilities. They are not a claim that those functions are implemented. See [SPEC.md](SPEC.md) for the vision and this section for present behavior.

## Features

### Quantum atlas
1. **Node catalogue** — 14 QKD links, repeaters, satellites, sensors, QRNG beacons, processors, and PQC gateways.
2. **Search and filters** — by free text, category, region, and link state.
3. **Risk ranking** — deterministic risk score derived from state and seed.
4. **Node dossier** — summary, six link metrics, a 12-point history, and related nodes.
5. **Portfolio analytics** — totals by state and category, average risk, top five exposures.
6. **Shareable views** — encode the current node and filters into a URL-safe token.

### Deterministic photonics
7. **Seeded PRNG** — FNV-1a seed derivation plus Mulberry32, identical on every platform.
8. **Network archetypes** — fibre QKD, free-space satellite, repeater chains, sensors, entropy sources, processors, and gateways.
9. **Link-state model** — locked, drifting, and compromised nodes with distinct risk behaviour.
10. **History series** — a comparable 12-period fidelity trend per node.
11. **Related-node graph** — category neighbours plus cross-category discovery.
12. **Seed explanation** — the assistant describes exactly how the seed propagates.

### Simulation lab
13. **Six network scenarios** — link degradation, eavesdropper, repeater failure, satellite pass, entanglement purification, and key rotation.
14. **Intensity and horizon controls** — 0–1 intensity over 1–72 simulated hours.
15. **Impact scoring** — severity-weighted, bounded 0–100.
16. **Timeline projection** — availability, load, and risk at seven checkpoints.
17. **Cascade analysis** — affected nodes with per-node severity.
18. **Actionable recommendations** — three protocol-aware steps per scenario.

### Assistant and integrations
19. **Intent-aware quantum engineer** — focuses nodes, opens pages, and queues simulations from natural language.
20. **Structured API** — every capability is available headlessly under `/api/v1`.

### Cryptographic inventory
21. **Scoped records** — one workspace per system, team, or organization, holding metadata only: never key material.
22. **Server-side views** — free-text search plus filters for migration status, target standard, sensitivity, and asset type, with name, recency, and attention sort orders.
23. **Readiness report** — migration-status distribution, algorithm-family rollup (RSA, elliptic curve, post-quantum, symmetric…), average attention score, long-lived-data count, overdue and due-soon targets, and a top-five attention queue.
24. **Per-record editing** — update any inventory field from the client editor or with a `PATCH` request.
25. **Exports** — spreadsheet-safe CSV that follows the current filtered view, plus JSON.
26. **Crypto-agility roadmap** — the inventory sequenced into five documented phases (discover, assess, plan, migrate, verify) with exit criteria, flags, overdue count and concrete next actions.
27. **Board-ready summary** — the roadmap exported as a Markdown document with the snapshot, phase table, attention queue and every caveat included.

---

## Quick start

Prerequisites: **Node 20.11+**, **npm 10+**.

```bash
git clone https://github.com/shivang-jindal/QuantumNexus.git
cd QuantumNexus
npm install
npm run dev
```

- Web: <http://localhost:5173>
- API: <http://localhost:4000/health>

Copy `.env.example` to `.env` to change ports, CORS origins, or logging.

---

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | API + web with prefixed output |
| `npm run dev:server` | API only (tsx watch) |
| `npm run dev:client` | Vite dev server only |
| `npm run typecheck` | Shared build, then server and client type-checks |
| `npm run lint` | ESLint over the whole workspace |
| `npm test` | Vitest unit + integration suite |
| `npm run build` | Production build for shared, server, and client |
| `npm run verify` | The full gate: typecheck → lint → test → build |
| `npm run smoke` | Post-deployment smoke test against a running API |

---

## API

All endpoints are under `/api/v1` and validate input with Zod.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Liveness/uptime probe |
| `GET` | `/api/v1/version` | Service name and API version |
| `GET` | `/api/v1/capabilities` | Categories, regions, metrics, actions |
| `GET` | `/api/v1/catalog` | Search and filter nodes |
| `GET` | `/api/v1/catalog/:id` | Detail with history and related nodes |
| `GET` | `/api/v1/analytics/summary` | Portfolio analytics |
| `POST` | `/api/v1/simulate` | Run a deterministic intervention |
| `POST` | `/api/v1/ai/chat` | Quantum-engineer reply plus actions |
| `POST` | `/api/v1/share-links` | Encode a shareable view |
| `GET` | `/api/v1/share-links/:token` | Decode a shareable view |
| `GET`/`POST` | `/api/v1/workspaces` | List or create protocol-study and inventory scopes |
| `DELETE` | `/api/v1/workspaces/:id` | Delete a scope with its runs and inventory |
| `GET`/`POST` | `/api/v1/workspaces/:id/assets` | List (filtered) or add inventory records |
| `PATCH`/`DELETE` | `/api/v1/workspaces/:id/assets/:assetId` | Update or remove one inventory record |
| `GET` | `/api/v1/workspaces/:id/inventory/report` | Readiness summary and attention queue |
| `GET` | `/api/v1/workspaces/:id/inventory/export` | CSV export of the filtered inventory |
| `GET` | `/api/v1/workspaces/:id/inventory/roadmap` | Five-phase migration roadmap as JSON |
| `GET` | `/api/v1/workspaces/:id/inventory/roadmap/export` | Board-ready migration summary as Markdown |
| `POST` | `/api/v1/workspaces/:id/runs` | Save a simulation report to a study |

Validation failures return `400` with a machine-readable `issues` array.
Unknown routes return a structured `404`, and unexpected failures never leak
internals.

---

## Architecture

```
QuantumNexus/
├── client/                 # React 18 + Vite 6 + Tailwind v4
│   └── src/
│       ├── components/     # shell, quantum globe, sparkline, toasts
│       ├── pages/          # overview, atlas, simulator, engineer, settings
│       └── store/          # Zustand filters and selection
├── server/
│   └── src/
│       ├── domain/engine.ts  # deterministic link budget + simulation
│       ├── http/             # routes and middleware
│       └── app.ts            # testable Express factory
├── shared/                 # Zod schemas, catalogue, derived types
└── scripts/                # dev launcher, verify pipeline, smoke test
```

`createApp({ config, logger })` keeps the HTTP layer testable without binding a
port; the engine has no I/O and can be imported anywhere.

---

## Testing

The suite covers deterministic generation, filtering, pagination, risk scoring,
simulation bounds, share-link round-trips, assistant intents, validation, and
every public endpoint:

```bash
npm test
```

---

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and
the [Code of Conduct](CODE_OF_CONDUCT.md). Security reports go through
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Shivang Jindal

## Firebase

- **Project:** `nexhub-github` (all Nex sites share this project).
- **Hosting site:** https://quantumnexus-nex.web.app
- **Web app:** none registered for this site; reuse the shared web config below.
- **Web config (public by design - the apiKey is not a secret):**
  ```js
  { apiKey: "AIzaSyARiystwHlevMcBQQRtmhn6ABlLz72Dzos", authDomain: "nexhub-github.firebaseapp.com",
    projectId: "nexhub-github", storageBucket: "nexhub-github.firebasestorage.app", messagingSenderId: "558198861790" }
  ```
- **Deploy:** `npm run build`, then `firebase deploy --only hosting:quantumnexus-nex --project nexhub-github`
  (requires `{ "hosting": { "site": "quantumnexus-nex", "public": "client/dist" } }` in `firebase.json`).
- **Authorized domains:** Firebase console -> Authentication -> Settings -> Authorized domains -> add `quantumnexus-nex.web.app`.
- **Project quota:** new Firebase projects cannot be created (the org is at its 9-project limit), so new products get another Hosting site inside an existing project.
