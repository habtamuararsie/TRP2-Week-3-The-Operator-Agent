# Canonical interfaces

**Status:** proposed contract definitions. `schemas/operator-records.schema.json` is a draft machine-readable design for core records, but no runtime validator or contract tests are implemented. `schema_version` is mandatory. Breaking fields or semantics require a major interface version and approved change record as defined by `ARCHITECTURE_CONSTITUTION.md`.

## Common envelope

All internal event/task/result/decision records use:

| Field | Type / rule |
|---|---|
| `schema_version` | Required string, e.g. `1.0.0` |
| `message_id` | Required globally unique stable ID |
| `correlation_id` | Required workflow/business correlation ID |
| `causation_id` | Nullable originating event/action ID |
| `created_at` | Required UTC timestamp |
| `actor` | `{type,id,version?}`; never inferred from untrusted content |
| `payload` | Object conforming to the declared record type |

Records are immutable after acceptance. Corrections are new records with `supersedes_id`; do not rewrite history. Timestamps are observation time; business-effective time is a separate field when needed.

## Goal record

Required: `goal_id`, `version`, `owner_id`, `objective`, `success_measure {metric,unit,definition}`, `target_value`, `current_value`, `start_at`, `deadline`, `priority`, `constraints[]`, `budget_limit {amount,currency,period}`, `status`, `created_at`, `updated_at`, `evidence_refs[]`. `target_value`, measure definition and budget can be unset only while status is `needs_owner_input`; no execution planning as if unset values were known. Progress records reference measured events, not LLM estimates.

## Durable event

Required: `event_id` (stable producer identity), `event_type`, `source`, `occurred_at`, `received_at`, `entity_refs[]`, `payload_ref` or validated payload, `dedupe_key`, `trust_class`, `schema_version`. The inbox tracks `received → validated → claimed → processed` or `rejected/blocked`; duplicate delivery returns the original event processing identity. External content is marked untrusted and stored by reference where possible. A scheduled event includes `schedule_id`, `due_at`, recurrence/version and cancellation state.

## Job/task request

Required: `task_id`, `goal_id`, `agent_id`, pinned `agent_version`, `task_type`, typed `input_ref` or payload (exactly one), `expected_output_schema`, `context_recipe_version`, `permissions_snapshot`, `deadline`, `step_budget`, `cost_budget`, `priority`, `parent_task_id?`, and `idempotency_key`. Lifecycle: `created → ready → running → waiting_approval/waiting_event → resumed → completed`; controlled outcomes include `blocked`, `failed`, `cancelled`, `unknown_outcome`. A lease contains owner worker, lease ID and expiry; expired leases may be reclaimed only through durable state transition.

## Agent result and handoff

Required: `task_id`, `agent_id/version`, `status`, `summary`, `facts[] {value,source_ref,observed_at,confidence}`, `proposals[]`, `open_questions[]`, `commitments[]`, `evidence_refs[]`, `usage`, `cost`, `error?`. Result status is one of `completed`, `needs_owner`, `blocked`, `failed`, `unknown`. A result is not itself an external-action receipt. Any proposal must reference an action schema and be independently policy-checked.

`usage` identifies `provider_ref`, `model_ref`, `request_id`, `input_tokens`, `output_tokens`, `cost_status` (`measured|estimated|unknown`), optional `cost_amount`, `currency`, `rate_source_ref`, and `observed_at`. Unknown usage/cost is explicit and is never converted to zero.

## Context recipe and trace

`ContextRecipe` requires `recipe_id`, `version`, `agent_id`, `sections[]`, `excluded_sources[]`, `read_permissions[]`, `write_permissions[]`, `max_context_tokens`, `output_reserve_tokens`, `compaction_policy_ref`, and lineage. Each section declares `section_id`, `source_ref`, `form`, `trust_class`, `max_tokens`, `required`, and freshness rule. The builder emits a context snapshot with section/source versions and measured token counts.

`TraceRecord` requires `trace_id`, `correlation_id`, `trigger_ref`, `goal_id`, `task_id`, `agent_id/version`, `context_recipe_version`, `context_snapshot {source_refs,section_token_counts,total_input_tokens}`, model/provider usage, `policy_decision_refs[]`, `approval_refs[]`, `action_refs[]`, `memory_write_refs[]`, result/status, evidence refs and timestamp. Trace records must support reconstructing why an action occurred without exposing secrets or requiring raw hidden reasoning.

## Action proposal and policy decision

Proposal required fields: `action_id`, `action_type`, `actor`, `target`, `payload_ref`, `payload_digest`, `goal_id`, `policy_version_requested`, `rule_refs[]`, `evidence_refs[]`, `idempotency_key`, `requested_at`. Policy result required fields: `decision_id`, `action_id`, `tier`, `reason_codes[]`, `explanation`, `rule_versions[]`, `consent_snapshot`, `approval_id?`, `valid_until`, `evaluated_at`. Tiers are `ACT`, `ACT_AND_NOTIFY`, `REQUIRE_APPROVAL`, `NEVER`. Executor accepts only a current decision bound to the exact payload digest and target.

## Approval record

Required: `approval_id`, `action_id`, `action_type`, `target_id`, `product_id?`, `product_version?`, `terms_digest?`, `amount?`, `currency?`, `scope`, `requester_id`, `approver_id`, `decision`, `policy_version`, `requested_at`, `decided_at?`, `expires_at`, `evidence_refs[]`. Decision is `pending`, `approved`, `rejected`, `withdrawn`, `expired`. Approval cannot be reused for a different digest, target, product or policy-sensitive condition.

## Memory entry

Required: `memory_id`, `scope` (`prospect_person|system_work|business`), `entity_id`, `key`, `value` or secure `content_ref`, `source_ref`, `recorded_at`, `valid_from`, `confidence`, `sensitivity`, `supersedes_id?`, `retention_state`, `write_actor`, `version`. An opt-out is a sourced consent state with durable priority. Forget requests create an auditable privacy event and execute the approved deletion/retention policy; the handling of immutable traces remains an owner/privacy decision and must not be silently assumed.

## Delivery adapter contract

The logical operator contract is detailed in `DELIVERY_INTEGRATION.md`. In brief:

- `preparePilot(request) → PreparedPilot | ValidationError`; no side effect.
- `submitApprovedPilot(prepared, approval) → DeliveryObservation`; side effect, one stable order identity.
- `getPilotStatus(order_id) → DeliveryObservation`; no submission.
- `reconcilePilot(order_id, idempotency_key) → completed | failed | not_performed | unknown + evidence`; no submission.
- `getDeliveryEvidence(order_id) → evidence refs | unsupported | unknown`; no claims without evidence.

`DeliveryObservation` has `order_id`, `state` (`accepted|processing|completed|failed|unknown`), `observed_at`, `external_ref?`, `evidence_refs[]`, `reason?`, `source_authority`. Only authoritative evidence may yield `completed`, `failed` or `not_performed`. Unknown is sticky absent reconciliation; never auto-retry.

## CEO control interface

Owner commands are durable authenticated events with command ID and idempotency key: `set_goal`, `change_priority`, `approve_action`, `reject_action`, `pause_all`, `resume_all`, `request_report`, `request_forget`. The command response returns accepted/rejected, reason, resulting version/decision ID, pending work affected, and evidence reference. An ordinary conversational request is first parsed to a proposed command and shown for confirmation when the command changes authority, price, rule, or external action.

## Compatibility and validation

Before activation, validate required fields, types, enum values, references, uniqueness, version compatibility and permission constraints. Unknown fields are rejected unless explicitly allowed by the schema version. Producers and consumers must declare supported versions. Contract tests and generated JSON Schemas are a later implementation deliverable; this document does not claim those validators exist.
