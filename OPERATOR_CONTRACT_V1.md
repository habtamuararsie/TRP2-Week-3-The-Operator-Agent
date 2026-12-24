# Operator contract v1 front door

This prototype implements the mentor-provided MCP tool names and signed Streamable HTTP entry point. The work is tracked as a proposed compatibility addition in `OPERATOR_CONTRACT_V1_CHANGE_PROPOSAL.md`; the constitution remains proposed and owner review is pending. `ARCHITECTURE_MANIFEST.json` hashes have not been regenerated because that would imply an owner-approved baseline update.

## Run locally

Requires Node.js 24 or later and the registered Standard Webhooks secret:

```powershell
$env:OPERATOR_WEBHOOK_SECRET = 'whsec_…'
$env:PORT = '3000'
npm start
```

The endpoint listens at `http://127.0.0.1:3000/mcp` by default. For an exposed HTTPS endpoint, terminate TLS at a trusted proxy and preserve the signed request body and webhook headers. Relay registration is not implemented.

The SQLite path defaults to `./operator-state.sqlite` and can be changed with `OPERATOR_DB_PATH`. It stores start/event/stop responses, webhook IDs, and the stop state. Protect this file as operational state.

## Current tool behavior

| Tool | Prototype behavior |
|---|---|
| `describe` | Returns the exact operator contract identity and five tool capabilities. |
| `start_session` | Persists and repeats the first answer for each `run_id`. Returns `accepted: false` until the world adapter and its exact tool schemas exist. |
| `deliver` | Persists the first response for each `event_id`; returns `deferred` until event handling is integrated, or `ignored` after stop. |
| `status` | Reports `idle`, `working`, or `stopped`; `in_flight` is currently empty because no workflow executor is connected. |
| `stop` | Persists a global stop for this operator database and reports the currently journaled open action count. |

Signed HTTP requests require `webhook-id`, `webhook-timestamp`, and `webhook-signature`. The HMAC-SHA256 signature is checked over `webhook-id.timestamp.raw-body`; timestamps more than five minutes away are rejected. A webhook ID cannot be reused with a different body. Tool-level stable IDs remain the source of operation idempotency.

This prototype does not connect to the world, does not execute prospect or delivery actions, does not resume after stop, and does not establish a Sim Hours health/contract pass. Exact world tool schemas, auth registration details, and owner confirmation are outstanding.
