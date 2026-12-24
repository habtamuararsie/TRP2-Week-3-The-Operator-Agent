# Persistence and recovery design

**Status:** proposed contract; no database, durable workflow engine, journal or recovery test exists in this workspace.

## Always-on behavior

The runtime is an application worker on an available host. It listens for owner commands and market/integration events, loads durable scheduled work, and runs a deterministic heartbeat. No model call loops forever. The heartbeat checks due jobs, expired leases, health, stuck work and overdue commitments; it invokes an agent only when judgment is required. If the host is down, work waits in durable storage and resumes after restart. 24/7 execution requires a continuously available host; no software can act while a local machine is powered off.

## Durable business lifecycle

Goal, event, task, approval, memory, action and checkpoint records use the contracts in `INTERFACES.md`. Job lifecycle:

`CREATED → READY → RUNNING → (WAITING_APPROVAL | WAITING_EVENT | WAITING_TIMER) → RESUMED → COMPLETED`

Controlled terminal states: `BLOCKED`, `FAILED`, `CANCELLED`, `UNKNOWN_OUTCOME`. Keep `FAILED` distinct from `UNKNOWN_OUTCOME`: failure is authoritative evidence no requested effect completed; unknown means the effect may have happened.

Event intake validates schema and producer, persists an inbox record, deduplicates stable `event_id`, then claims it with a lease and transactionally creates/resumes a job. Duplicate events point to the original processing record. Periodic work stores its schedule/version and next due time, not an in-memory timer alone. Owner goal/rule changes create new versioned events and invalidate stale dependent work/approvals.

Checkpoints preserve goal/workflow ID, pinned agent and context recipe versions, task phase, input references, outputs, pending approval/event/timer IDs, memory pointers, budget, action IDs and resume point. Persist the state transition before acknowledging event completion. Worker leases protect work ownership; only one worker may hold a valid lease. Multi-process/distributed locking semantics remain a storage choice and must be verified before scaling workers.

## External action protocol

For every side effect (mail, calendar, delivery):

1. Validate actor/tool scope, target and current state.
2. Evaluate current policy and exact approval requirement.
3. Canonicalize payload and compute payload digest plus stable logical idempotency key.
4. Persist `STARTED` intent, key, digest, policy/approval and source versions before call.
5. Call adapter once with stable identity where supported.
6. Persist response/reference and observation; record `accepted` separately from `completed`.
7. Update pipeline/memory and emit a result event only from persisted evidence.

If the worker crashes after step 5, startup changes unresolved `STARTED` effects to `UNKNOWN_OUTCOME` and asks the adapter for authoritative reconciliation. Reconcile by the same action/order identity. Retry only when evidence proves `not_performed` and the adapter contract says replay is safe; never retry `unknown`. If no authoritative reconciliation exists, stay blocked and route a concise owner/operator task. Owner approval does not resolve technical ambiguity.

Stable action identity is scoped to the logical effect (entity + action type + campaign step/order + versioned payload), not a worker attempt. Same identity/same digest resolves to the existing record; same identity/different digest is a conflict. New terms require new approval and a new logical action only after the old outcome is known. Never claim global exactly-once behavior across an endpoint that offers neither idempotency nor reconciliation.

## Recovery procedure

On startup or worker recovery:

1. Verify durable store and configuration versions; keep outbound actions disabled if required stores are unavailable.
2. Load current owner/rules/product versions and global kill-switch state.
3. Replay unprocessed events by stable ID and reclaim only expired leases.
4. Restore timers, checkpoints and approval waits.
5. Mark in-flight external effects unknown; reconcile before any retry or customer statement.
6. Resume only internal/idempotent work or externally confirmed safe work.
7. Emit a recovery trace/report listing resumed, blocked and unresolved work.
8. Re-enable normal scheduling only when recovery checks pass and kill switch is not active.

Never reset pipeline, commitments, opt-outs or operation history because a process restarted. Corrupt/unreadable state is a stop-and-escalate condition; do not bootstrap empty state and contact again.

## Pause, resume and safe degradation

`PAUSED` is durable global state. Pause blocks model-triggered external actions, queued sends, calendar changes and delivery submission; it does not erase events, checkpoints or approvals. Read-only health/report/reconciliation may continue if independently safe. Resume is an owner-authenticated event, records actor/time/reason, checks outstanding unknown actions and changed rule/offer versions, invalidates stale approvals and re-runs policy before work. A restart never clears pause.

If trace/audit persistence, policy evaluation, consent state, current product version, approval status or operation journal is unavailable, block consequential action. Low-risk deterministic health reporting can continue if the kill-switch control remains available.

## Required recovery evidence (future)

Test duplicate event delivery, worker lease expiry, crash before/after side-effect call, lost response, delayed completion after timeout, stale approval after price/rule change, malformed/corrupt state, kill/pause during queued work, resume and unknown reconciliation. Record action IDs, external references and before/after state. The Week 2 handoff reports that Relay integration/reconciliation are currently absent; mock tests cannot establish production recovery.
