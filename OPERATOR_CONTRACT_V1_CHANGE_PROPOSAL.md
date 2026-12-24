# Operator contract v1 change proposal

**Change ID:** `CP-OPERATOR-CONTRACT-V1-001`  
**Lifecycle:** PROPOSED; owner approval not recorded  
**Source:** mentor-provided `operator@1.0.0` contract, received 2026-12-24

## Requested addition

Expose `describe`, `start_session`, `deliver`, `status`, and `stop` over MCP Streamable HTTP. Preserve the exact external identity strings (`contract: "operator"`, `contract_version: "1"`), idempotency keys (`run_id`, `event_id`, `stop_id`), and response bounds. Verify Standard Webhooks signatures and reject timestamps more than five minutes from server time for signed HTTP registration.

## Compatibility and affected contracts

This adds an external Sim Hours adapter boundary; it does not replace or alter the internal event, task, action-journal, policy, or delivery schemas. A future enabled adapter must map the external contract into the existing durable records and must not let model output bypass policy, approval, persistence, or the stop gate. The external `start_session` and event payloads do not yet map fully to internal records because the exact Sim Hours world tools and schemas were not supplied.

Affected components: A1 Lead Operator, A5 Job Planner/Scheduler, D2 Checkpoint and Operation Journal, D3 Trace/Audit Store, D6 Identity/Secrets/Runtime/Kill Switch, and the Streamable HTTP integration boundary.

## Security and runtime impact

The signed HTTPS mode requires the registered `whsec_…` secret in `OPERATOR_WEBHOOK_SECRET`; it is not stored in SQLite or included in logs. The local server binds to loopback by default. Relay transport is not implemented. The database provides durable deduplication and stop state for one operator database/person.

## Implementation state and evidence required

Prototype code exposes the tool surface and persists idempotency results. Tests run with `npm.cmd test`: **15 passed, 0 failed**, including contract identity, duplicate start/deliver/stop IDs, persistence after restart, no action journal writes after stop, signature/expiry rejection, and status. Until world tool names/schemas, registration mode, and owner authority are confirmed, it fails closed: `start_session` persists `accepted: false`; `deliver` persists `deferred`; no world call is made. `stop` persists the kill switch. This is not Sim Hours contract-pass evidence.

Before owner acceptance: supply the authoritative world MCP tool schemas and relay/HTTPS registration choice; implement the world adapter and event workflows; map the inputs to internal records; add contract and failure tests for retries, webhook signatures/replay, timeouts, concurrent requests, restart, and stop races; run those tests and record exact results; then request owner decision. No approval or compatibility version is asserted by this proposal.
