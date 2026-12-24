# Copperline Operator Agent (TRP2 Week 3)

Persistent, goal-driven Operator Agent implementing the five-tool MCP operator contract (`describe`, `start_session`, `deliver`, `status`, `stop`) backed by SQLite persistence, policy enforcement, specialist routing, and a deterministic local sandbox.

## Architecture
- **MCP Front Door**: `src/operator-server.mjs` (Streamable HTTP `/mcp` + Standard Webhooks auth in `src/webhook-auth.mjs`)
- **Contract & Runtime**: `src/operator-contract.mjs`, `src/operator-runtime.mjs`
- **Persistence & Schemas**: `src/store.mjs`, `src/records.mjs`, `schemas/operator-records.schema.json`, `schemas/runtime-records.schema.json`
- **Adapters**: `src/adapters.mjs` (`LocalSandboxAdapter` for local simulation; `FailClosedSimHoursAdapter` for unverified Sim Hours)
- **Specialists**: `research`, `outreach`, `conversation`, `pilot_delivery`

## Commands
- `npm.cmd test` — Run unit and end-to-end tests (`node --test`)
- `npm.cmd start` — Start the MCP server (`node src/operator-server.mjs`, requires `OPERATOR_WEBHOOK_SECRET=whsec_...`)
- `node evals/run-four-week-eval.mjs` — Run the 4-week local sandbox evaluation and generate `memory/`, `traces/`, `RESULTS.md`, `FAILURES.md`, `AUTONOMY.md`, `CLAIMS.md`

## Evidence Limitations & Blockers
- Local tests and 4-week evaluation run in `local-sandbox` mode with synthetic fixtures (`OFFER.md`, `RULES.md`, `market/fixtures.json`).
- Live Sim Hours execution remains fail-closed until official registered tool schemas and authentication contracts are verified.
- Production delivery is disabled (`NEVER` policy tier).
