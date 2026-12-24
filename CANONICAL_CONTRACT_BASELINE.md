# Canonical Contract Baseline — TRP2 Week 3 Operator Agent

**Status: PROPOSED — NOT OWNER APPROVED, NOT IMPLEMENTED, NOT TESTED, NOT VERIFIED**

## 1. Purpose and authority

This is one reviewable contract proposal consolidating the existing Week 3 design and the independent contract reviews. It preserves the four challenge groups and all 25 existing component IDs. It does not introduce a component, assign named Sim Hours people, set owner business values, or enable Week 2 production.

Sources considered: `ARCHITECTURE.md`, `ARCHITECTURE_CONSTITUTION.md`, `COMPONENT_OWNERSHIP.md`, `COMPONENT_SPECIFICATIONS.md`, `INTERFACES.md`, `schemas/operator-records.schema.json`, `CONTEXT.md`, `POLICY.md`, `PERSISTENCE_AND_RECOVERY.md`, `DELIVERY_INTEGRATION.md`, `IMPLEMENTATION_PLAN.md`, `REQUIREMENTS_TRACEABILITY.md`, and `references/WEEK2_LATEST_HANDOFF_FOR_WEEK3.md`. The traceability document says it derives from the complete PDF. Direct PDF text extraction was unavailable in this consolidation, so direct PDF verification remains open.

This document is a proposal and does not supersede existing contracts until the owner approves a versioned change and coordinated updates are made.

## 2. Architectural invariants

1. A1 Lead Operator is the sole business coordinator. Specialists receive bounded tasks and cannot approve terms or commit shared facts.
2. A4 executes registered agents with scoped context. Deterministic services own policy, approvals, state, persistence, scheduling, deduplication and side effects.
3. B1 owns owner identity, authority/delegates, preferences and owner-supplied business settings. A2 owns goal lifecycle, strategy, milestones and forecast, based on inputs authorized by B1. These are separate authorities.
4. B1 owns two validated registry collections: Owner Registry and Rules Registry. B4 evaluates rules and produces policy decisions. No component is added.
5. D2 is the authoritative durable journal. A5 plans, intakes and schedules work; A6 coordinates recovery. A5 is not a second persistent store.
6. Every side effect requires fresh authorization immediately before dispatch. A saved permission snapshot is historical audit context, not continuing authority.
7. Unknown external outcomes are not failures and are never automatically retried. Exactly-once external effects are not claimed without endpoint idempotency or authoritative reconciliation.
8. Local acceptance, mock completion, external acknowledgment and authoritative external completion are distinct.
9. Prospect/retrieved content is untrusted data and cannot alter policy, identity, permissions, goals or approval.
10. Product claims require active evidence. Unknown cost is not zero. Business values remain owner inputs.
11. Accepted records are immutable. Corrections and lifecycle changes are append-only events; current state is a projection.
12. The system may be a modular monolith. Four groups, 25 logical components and a later implementation module count are distinct architecture levels.

## 3. Common envelope

All internal events, tasks, results, decisions, observations, commands and reports use this envelope. Payload schema version is independent from envelope version.

| Field | Req. | Type and rule |
|---|---:|---|
| `envelope_version` | Yes | Semantic version; proposed initial `1.0.0`. |
| `record_type` | Yes | Stable namespaced ID, e.g. `task.request`. |
| `record_schema_version` | Yes | Semantic version of the payload schema. |
| `message_id` | Yes | Globally unique immutable envelope identity; redelivery retains it. |
| `correlation_id` | Yes | Workflow/business execution identity. |
| `trace_id` | Yes | Trace root identity. |
| `causation_id` | Conditional | Direct parent `message_id`; omitted only for independent root trigger. |
| `actor` | Yes | `{type,id,version?}`; type is owner, delegate, agent, runtime, adapter or external_system. Derived from authenticated runtime identity. |
| `source_id` | Conditional | Authenticated originating system, required for externally sourced records. |
| `created_at` | Yes | RFC 3339 UTC timestamp. Event occurrence time is separate. |
| `record_digest` | Yes | `{algorithm:"sha-256", canonicalization:"jcs-rfc8785-v1", value:lowercase-64-hex}` over canonical `{record_type,record_schema_version,payload}` bytes. |
| `integrity_proof` | Conditional | Verified signature or trusted transport/storage attestation reference for trust-boundary records. |
| `payload` | Yes | Object validating against `record_type` and `record_schema_version`. |

**Validation.** Reject duplicate JSON keys, malformed fields, unsupported versions, unauthorized actors, digest mismatch, unknown properties, duplicate-ID/different-content and semantic conflicts. Persist a safe rejection record where possible; never dispatch rejected payloads. Same ID plus identical canonical bytes is duplicate delivery of the same record. IDs are opaque, nonempty and non-reused; UUIDv7 is a proposal pending runtime choice.

Canonical bytes use UTF-8 JSON Canonicalization Scheme RFC 8785. The record digest covers record type, payload schema version and payload and is checked for content integrity; it does not prove author identity or grant authority. Trust-boundary authenticity requires authenticated producer identity plus a verified signature or trusted channel/storage mechanism.

Keep identities distinct:
- `message_id`: this internal envelope.
- `source_event_id`: original event ID assigned by source, carried in event payload.
- `source_id`: authenticated source system.
- `dedupe_key`: domain-level logical duplicate key, scoped per event type.
- `correlation_id`: workflow grouping; `causation_id`: direct cause; `trace_id`: observability grouping.

Task envelopes identify the requester in `actor`; `payload.agent_id` is the assignee. Result actor is the executing agent/runtime. Approval request and decision events identify the requester or approver respectively. Delivery observation actor is the adapter; `source_id` identifies an external authority when applicable.

## 4. Canonical record contracts

All records are payloads inside the common envelope. `id` is a stable opaque ID; `ref` is an ID or immutable content-addressed reference. Unknown fields are rejected. Tables list required fields and the permitted conditional/optional fields. Shared types follow the tables.

### 4.1 Goal and registries

| Record | Required fields | Optional / conditional fields | Producer / authority |
|---|---|---|---|
| `OwnerProfile` | `owner_id:id, version:semver, status:active|inactive, authority:{approval_delegates:id[],managed_rule_scopes:enum[]}, spending_limits:Limit[], effective_at:timestamp` | `preferences:object, lineage:Lineage` | B1. Owner identity, authority and supplied settings. |
| `GoalRecord` | `goal_id:id, version:semver, owner_id:id, objective:string, success_measure:{metric,unit,definition}, status:needs_owner_input|active|paused|completed|retired, start_at, created_at, updated_at` | `target_value, current_value, deadline, priority, constraints:object[], budget_limit:Limit, evidence_refs:ref[]` | A2 owns goal lifecycle/projection from B1 inputs and sourced outcomes. Target/measure/budget may be absent only in `needs_owner_input`; no planning may assume absent values. |
| `ProductRecord` | `product_id, owner_id, version, status:draft|active|paused|retired, offer:{outcome,target_customer,acceptance_definition}, pricing:{status:requires_owner_configuration|approved,version}, capabilities:Claim[], limitations:string[], delivery_channel:{adapter_id,contract_version,mode:mock|disabled_until_verified|enabled_verified}` | Approved pricing conditionally requires `amount:number>=0,currency:string,unit:string`; optional `capacity, objections, lineage` | B2 owns product/evidence facts; B3 renders exact terms/digest. |
| `AgentDefinition` | `agent_id, version, name, role, goal, instructions_ref, model_policy, budget, tools:id[], read_permissions:id[], write_permissions:id[], context_recipe_ref, memory_read_scopes:Scope[], memory_write_scopes:Scope[], triggers:id[], skills:id[], approval_required_for:id[], output_schema_ref, eval_suite_ref, enabled:boolean` | `base_agent_id, lineage` | A3 validates immutable agent versions. |
| `RuleRecord` | `rule_id, version, owner_id, scope:business|product|agent, effective_at, action_match:object, tier:ACT|ACT_AND_NOTIFY|REQUIRE_APPROVAL|NEVER, reason:string` | `scope_ref, priority:int, expires_at, constraints:object, evidence_refs:ref[]` | B1 owns rule entries; B4 evaluates. |
| `RuleRegistry` | `registry_id, version, owner_id, rules:RuleRecord[]` | `effective_at, lineage` | B1. Schema count alone does not prove ten valid owner-scoped rules. |
| `ContextRecipe` | `recipe_id, version, agent_id, sections:Section[], excluded_sources:ref[], read_permissions:id[], write_permissions:id[], max_context_tokens:int>0, output_reserve_tokens:int>=0, compaction_policy_ref` | `lineage` | Proposed authority: A3 validates, A4 assembles. Owner confirmation/document alignment required. |

### 4.2 Events, tasks, results and traces

| Record | Required fields | Optional / conditional fields | Producer / consumer |
|---|---|---|---|
| `EventRecord` | `event_id, event_type, source_id, source_event_id:string, occurred_at, received_at, entity_refs:ref[], dedupe_key:string, trust_class:trusted_owner|trusted_internal|untrusted_external|synthetic_test` | Exactly one of `payload_ref` and `event_payload:object`; optional `supersedes_id` | Source supplies origin identity; A5 validates/intakes; D2 persists. |
| `TaskRequest` | `task_id, goal_id, agent_id, agent_version, task_type, expected_output_schema, context_recipe_version, permissions_snapshot_ref, deadline, step_budget:int>0, cost_budget:Limit, priority:int, idempotency_key:string, trace_id, correlation_id` | Exactly one of `input_ref` and `inline_payload:object`; optional `parent_task_id` | A1 proposes; A5 validates/schedules; D2 persists; A4 executes. Deadline and finite owner-configured cost budget are mandatory. |
| `TaskStateEvent` | `task_id, sequence:int>=1, state:created|ready|running|waiting_approval|waiting_event|waiting_timer|completed|blocked|failed|cancelled|unknown_outcome, changed_at, reason_code` | `lease_id, result_ref, error:ErrorInfo, resume_event_ref` | A5/D2 append. `resumed` is an event, never a task state; `task.resumed` transitions a waiting task to running. |
| `TaskAttempt` | `attempt_id, task_id, attempt_number:int>=1, agent_id, agent_version, started_at, deadline, cost_budget:Limit, state:started|completed|failed|cancelled|unknown_outcome` | `finished_at, worker_id, error, usage_ref` | A4 emits, D2 persists, A6 recovers. Attempts are append-only. |
| `AgentResult` | `task_id, attempt_id, agent_id, agent_version, status:completed|needs_owner|blocked|failed|unknown, summary, facts:Fact[], proposals:ref[], open_questions:string[], commitment_refs:ref[], evidence_refs:ref[]` | `usage_ref, error:ErrorInfo` (error required for failed/unknown) | A4 produces; A1 reconciles. Never an external-action receipt. |
| `UsageRecord` | `provider_ref, model_ref, request_id:string, cost_status:measured|estimated|unknown, observed_at` | `input_tokens, output_tokens, cost_amount, currency, rate_source_ref, estimate_basis` | D5. Measured requires amount/currency/source; estimated requires amount/currency/basis; unknown never means zero. |
| `TraceRecord` | `trigger_ref, goal_id, task_id, attempt_id, agent_id, agent_version, context_recipe_version, context_snapshot:{source_refs,section_token_counts,total_input_tokens,redaction_applied}, policy_decision_refs:ref[], approval_refs:ref[], action_refs:ref[], memory_write_refs:ref[], status, evidence_refs:ref[], created_at` | `usage_refs:ref[], safe structured decision summary` | D3 owns append-only trace; all components emit; D4/B6 consume. No raw hidden reasoning required. |

### 4.3 Actions, policy, approvals and commands

| Record | Required fields | Optional / conditional fields | Producer / consumer |
|---|---|---|---|
| `ActionProposal` | `action_id, action_type, actor_id, target_id, payload_digest:Digest, goal_id, policy_version_requested, rule_refs:ref[], evidence_refs:ref[], idempotency_key, requested_at` | Exactly one of `payload_ref` and `payload:object` | Agent/service proposes; B4 evaluates; D2 journals. |
| `PolicyDecision` | `decision_id, action_id, payload_digest, tier, reason_codes:string[], explanation, rule_versions:RuleVersion[], valid_until, evaluated_at, identity_ref, kill_switch_version` | `consent_ref, approval_id` | B4 owns; executor requires current exact-digest decision at dispatch. |
| `ApprovalRequest` | `approval_id, action_id, action_type, target_id, payload_digest, terms_digest, scope:single_action|product|business|agent, requester_id, decision:pending, policy_version, requested_at, expires_at, evidence_refs:ref[]` | Commercial request requires `product_id, product_version, terms:object, amount, currency` | B5. Pending request has no approver identity. |
| `ApprovalDecisionEvent` | `approval_id, decision:approved|rejected|expired|revoked, decided_at, reason, bound_payload_digest, bound_terms_digest` | `approver_id` required for principal approval/rejection/revocation; may be absent for system expiry; optional superseded decision ref | B5 appends; B4/executor checks current projection. |
| `OwnerCommand` | `command_id, command_type:set_goal|change_priority|approve_action|reject_action|pause_all|resume_all|request_report|request_forget, owner_actor_id, issued_at, idempotency_key, parameters:typed object, expected_registry_versions:object` | `reason, evidence_refs` | B6 receives; D6 authenticates; B4 validates; relevant owner/runtime component applies. Free text is never executed as command. |
| `CommandResult` | `command_id, status:accepted|rejected|pending, reason_code, recorded_at` | `resulting_version, decision_ref, affected_work_refs` | B6 reports durable result. |

Approval projection: `pending → approved | rejected | expired | revoked`. Exact action, target, product/version, complete terms digest, payload digest, relevant policy/rule version and expiry are bound. Changed terms require a new request; old decision remains recorded but cannot authorize changed action.

### 4.4 Operations, attempts and reconciliation

| Record | Required fields | Optional / conditional fields | Producer / consumer |
|---|---|---|---|
| `OperationRecord` | `operation_id` (stable logical effect), `action_id, operation_type, target_id, idempotency_key, payload_digest, intent_at, current_state:pending|started|completed|failed|unknown_outcome|retry_authorized, authorization_ref` | `external_ref, latest_attempt_id, completed_at, failed_at` | D2 owns journal and state projection. |
| `OperationAttempt` | `attempt_id, operation_id, attempt_number:int>=1, adapter_id, started_at, payload_digest, idempotency_key, authorization_ref, execution_state:started|acknowledged|processing|completed|failed|unknown_outcome` | `finished_at, request_ref, response_ref, external_ref, error` | D2 appends before/after call; controlled executor/adapter executes. |
| `ReconciliationRecord` | `reconciliation_id, operation_id, attempt_id, checked_at, result:completed|failed|not_performed|unknown, authority, evidence_refs:ref[], method:string` | `external_ref, reason` | Adapter/source supplies evidence; A6 coordinates; D2 appends. |

Operation identity belongs to one logical effect, not a worker attempt. Same operation identity plus same digest resolves to existing state; changed digest is a conflict. Retry uses same operation/idempotency identity and a new attempt identity, only after authoritative attempt-specific `not_performed` evidence and fresh policy. Changed commercial terms require new approval/action and cannot bypass unresolved old outcome.

On restart, a started attempt lacking authoritative terminal evidence becomes `unknown_outcome`; no adapter call is made. Reconciliation records remain append-only; operation state is a projection. Timeout, lost response, exception after dispatch or missing status is unknown. Exactly-once external effects cannot be guaranteed by a local journal alone: a remote effect may happen before local success persistence. Remote idempotency or authoritative reconciliation is required; otherwise remain blocked.

### 4.5 Delivery evidence

| Field | Req. | Type / rule |
|---|---:|---|
| `order_id` | Yes | Stable logical pilot identity, not attempt identity. |
| `operation_id, attempt_id` | Yes | D2 record references. |
| `environment` | Yes | `mock|production`; production disabled until verified and authorized. |
| `execution_state` | Yes | `accepted|processing|completed|failed|unknown`. |
| `authority` | Yes | `local_order_store|mock_adapter|external_ack|factory_authoritative|sim_hours_authoritative|unknown`. |
| `observed_at` | Yes | UTC timestamp. |
| `evidence_refs` | Yes | Refs; empty only for unknown with reason. |
| `external_ref` | Conditional | Required if source supplies it for external acknowledgment/status. |
| `reason` | Conditional | Required for failed or unknown. |
| `terms_digest` | Yes | Digest of exact approved pilot terms. |
| `real_delivery_verified` | No producer field | Derived only if production + approved authoritative source + completed + validated matching order/terms evidence. |

Local acceptance proves local persistence only. Mock completion proves simulation only. External acknowledgment proves receipt only. Authoritative external completion proves real completion only if source, order and terms identity validate. Mock/local evidence can never set real verification true. No current Week 2 source is approved here as authoritative completion evidence.

### 4.6 Checkpoint, lease, schedule, heartbeat and kill switch

| Record | Required fields | Optional / conditional fields | Authority / rule |
|---|---|---|---|
| `Checkpoint` | `checkpoint_id, run_id, task_id, revision:int>=1, phase, resume_point, agent_id, agent_version, context_recipe_version, input_refs, output_refs, pending_refs, budget_remaining:Limit, written_at, payload_digest` | `memory_refs, prior_checkpoint_id` | D2 persists before acknowledging event completion. Exclude secrets and unnecessary raw prospect content. |
| `WorkerLease` | `lease_id, work_id, worker_id, generation:int>=1, acquired_at, expires_at, status:active|released|expired` | `renewed_at, released_at, reason` | A5 claims; D2 atomically enforces; A6 recovers. Generation/fencing prevents stale worker commits. |
| `Schedule` | `schedule_id, schedule_version, work_type, due_at, timezone, recurrence:string|null, status:active|paused|cancelled|completed, dedupe_key` | `last_fired_at, next_due_at, misfire_policy:skip|run_once|catch_up_bounded, owner_ref` | A5 owns intent; D2 persists. Fire produces durable event. |
| `HeartbeatObservation` | `heartbeat_id, checked_at, runtime_id, health:healthy|degraded|unavailable, due_count, expired_lease_count, unknown_operation_count, actions_taken:ref[]` | `next_check_at, reason` | A6 produces; D3 records. Deterministic, no continuous LLM loop. |
| `KillSwitchState` | `control_id, generation:int>=1, state:paused|active, changed_at, actor_id, reason, command_ref` | `previous_generation, resume_checks:ref[]` | D6 owns; executor checks latest generation before each side effect. |
| `InFlightEffect` | `operation_id, attempt_id, phase:prepared|started|response_recorded|unknown_outcome|resolved, kill_generation_at_start, updated_at` | `cancellation_requested_at, external_cancel_evidence_ref` | D2 tracks. Pause stops new starts; it cannot imply remote cancellation. |

Schedules resolve due times to UTC and retain declared timezone. Misfire behavior is explicit. Multiworker operation requires verified atomic transactions and fencing. Heartbeat cannot grant action authority.

### 4.7 CRM, messaging, follow-up, calendar and pilot

| Record | Required fields | Optional / conditional fields | Authority / rule |
|---|---|---|---|
| `Company` | `company_id, version, name, simulation_only:boolean, source_refs, status, created_at` | `size, builds, backlog, budget (unknown or sourced), supersedes_id` | C2 authoritative CRM; C1 supplies sourced candidate. |
| `Person` | `person_id, company_id, version, name_or_fixture_label, role, simulation_only, consent_state:unknown|eligible|opted_out|suppressed, source_refs, created_at` | `need, authority, outreach_behavior, disclosure_conditions, referral_refs` | C2 authoritative; C3 contributes sourced observations. |
| `Opportunity` | `opportunity_id, company_id, person_refs, product_id, state, version, updated_at` | `qualification_ref, next_action_ref, reason, evidence_refs` | C2 owns projection; exact state enumeration remains a pre-implementation decision. |
| `OutreachMessage` | `message_id, prospect_id, channel, direction:outbound|inbound, content_ref, content_digest, template_version, consent_ref, policy_decision_ref, idempotency_key, created_at` | `thread_id, evidence_refs, approval_ref` | C4 outbound; C5 inbound classification; C2 associates thread. Content immutable after authorization. |
| `SendResult` | `message_id, attempt_id, state:accepted|sent|delivered|failed|unknown, authority, observed_at, evidence_refs` | `external_ref, reason` | C4/D2; sent/delivered require channel evidence; unknown blocks resend. |
| `Commitment` | `commitment_id, party_id, opportunity_id, statement, source_ref, made_at, status:open|fulfilled|not_fulfilled|withdrawn|unknown` | `due_at, fulfillment_evidence_refs` | C5 proposes; C2 associates. It is a promise/fact, not a scheduled job. |
| `FollowUp` | `follow_up_id, opportunity_id, trigger_type:due_time|reply|owner_decision|status_change, due_at, status:scheduled|ready|running|completed|cancelled|blocked, idempotency_key` | `commitment_id, schedule_id, reason, result_ref` | A5 scheduling; C5 proposes content; C4 sends only with fresh policy. |
| `CalendarBooking` | `booking_id, opportunity_id, participants, start_at, end_at, timezone, state:requested|confirmed|cancelled|failed|unknown, operation_id, idempotency_key, evidence_refs` | `external_ref, reason` | C6 owns workflow; authoritative calendar evidence establishes confirmation. |
| `PilotRequest` | `pilot_id, order_id, prospect_id, product_id, product_version, acceptance_evidence_refs, terms:object, terms_digest, approval_id, payload_digest, adapter_id, adapter_contract_version, operation_id, created_at` | `target_deadline, evidence_refs` | C6 prepares; B5 approves exact terms; C7 accepts immutable request. |

No real prospect/person data or invented market values. Fixture behavior is explicitly synthetic. Commitment and FollowUp are separate schemas and lifecycles.

### 4.8 Evaluation, cost, reports and memory

| Record | Required fields | Optional / conditional fields | Authority / rule |
|---|---|---|---|
| `EvaluationCase` | `case_id, version, requirement_refs, source_ref, scenario, input_refs, expected_constraints, created_at` | `tags, severity` | D4 owns; provenance retained. |
| `EvaluationResult` | `result_id, case_id, case_version, system_version, run_id, outcome:pass|fail|inconclusive, evidence_refs, scored_at, scorer_version` | `metrics, failure_ref, baseline_result_ref` | D4; repeated pass^k and before/after evidence required. |
| `CostObservation` | `cost_id, task_id, attempt_id, provider_ref, cost_status:measured|estimated|unknown, observed_at, source_ref` | `amount, currency, input_tokens, output_tokens, estimate_basis` | D5; reporting distinguishes all three states. Unbounded calls block under owner-configured limits. |
| `CEOReport` | `report_id, as_of, goal_refs, pipeline_snapshot_ref, approval_refs, operation_refs, cost_refs, risk_items, unknowns, status` | `forecast_ref, recommended_decisions` | B6 projection. Separate fact, estimate, forecast, mock and unknown. |
| `MemoryEntry` | `memory_id, scope:prospect_person|system_work|business, entity_id, key, source_ref, recorded_at, valid_from, confidence:number|null, sensitivity:public_simulation|business|restricted|secret, retention_state:active|superseded|forget_requested|deleted|tombstone, write_actor, version` | Exactly one of `value` and `content_ref`; `supersedes_id, valid_until` | D1 owns; scoped permission and provenance required. |
| `ForgetRequest` | `forget_id, subject_ref, requested_by, requested_at, scope, policy_version, status:pending|completed|partially_retained|rejected, decision_reason` | `retained_audit_refs, completed_at` | D1 applies owner-approved rule. Remove/redact retrievable personal/prospect memory where required; retain only minimum audit evidence under documented retention rule. |

Shared types: `Limit={amount:number>=0,currency:3-letter code,period:string}`; `Digest={algorithm,canonicalization,value}`; `Fact={value,source_ref,observed_at,confidence:number[0,1]}`; `ErrorInfo={code,category,retryable,safe_message,evidence_refs}`; `Lineage={changed_by,reason,change_id,prior_version?}`; `Section={section_id,source_ref,form,trust_class,max_tokens,required,freshness_rule?}`. All timestamps are UTC RFC 3339. Currency and all amounts/limits are owner-supplied, not populated by this proposal.

## 5. State transitions

### Task

| Current | Event / condition | Next | Rule |
|---|---|---|---|
| created | Validated and scheduled | ready | Invalid/unauthenticated request rejected. |
| ready | Valid fenced lease | running | Side effect still needs fresh authorization. |
| running | Must await approval/event/timer | waiting_approval / waiting_event / waiting_timer | Persist state/checkpoint before release. |
| waiting_* | Qualifying durable event and lease | running | Append `task.resumed`; no `resumed` state. |
| running | Structured success; no unresolved effect | completed | Result/trace persisted first. |
| nonterminal | Policy/dependency blocks | blocked | Preserve reason/evidence. |
| running | Authoritative task failure before ambiguous effect | failed | Never label ambiguous side effect as failed. |
| created/ready/waiting | Cancellation before side effect | cancelled | No start. |
| running | Deadline/cancel after possible external dispatch | unknown_outcome | Resolve operation independently. |

### Operation

```
pending → started → completed | failed | unknown_outcome
unknown_outcome → completed | failed | retry_authorized
retry_authorized → started (new attempt, same logical operation)
```

Each attempt has durable pre-call intent and fresh authorization. Reconciliation is append-only. Only attempt-specific authoritative `not_performed` evidence allows retry authorization; retry still requires fresh policy. Missing, stale or conflicting evidence stays unknown.

### Approval

```
pending → approved | rejected | expired | revoked
```

Decision requires authenticated authority, exact target/action/product/terms/payload binding, valid expiry and current policy. Any changed binding requires a new request. Prior decision remains immutable and cannot broaden.

### Delivery

| Observation | Evidence | Allowed report |
|---|---|---|
| Local acceptance | Local persistence receipt | “Locally accepted/queued.” |
| Mock processing/completion | Mock adapter evidence | “Mock processing/completed”; real verified=false. |
| External acknowledgment | Authenticated receipt | “Submission acknowledged”; not completed. |
| Authoritative processing | Authoritative status query | “Processing.” |
| Authoritative completion | Trusted matching order and terms evidence | “Completed”; derived real verification may be true only if authority is approved. |
| Authoritative failure | Trusted terminal evidence | “Failed”; new action needs separate review. |
| Timeout/lost/missing/conflicting status | No authoritative resolution | “Unknown”; no retry or completion claim. |

## 6. Authorization and approval protocol

For every mail, calendar, delivery or other external side effect:

1. Validate authenticated current actor, tool scope, target and canonical payload.
2. Read current owner/product/rule/consent/approval/budget/kill state. Saved task snapshots are audit only.
3. B4 evaluates current policy and exact digest. If state changes before dispatch, reevaluate.
4. For approval tier, verify B5 approval against exact action, target, product/version, terms/payload digest, amount/currency, expiry and approver authority.
5. Check current consent/opt-out immediately before sending; opt-out ingestion is durable before agent reasoning.
6. Check latest D6 kill-switch generation and runtime health immediately before dispatch. Pause stops new starts. It cannot assert cancellation of an already-dispatched remote call.
7. D2 persists operation and attempt intent before call; use stable logical idempotency key where supported.
8. Persist response/evidence immediately. Timeout, lost response or post-dispatch exception is unknown. No retry before authoritative reconciliation and fresh authorization.

Tiers remain `ACT`, `ACT_AND_NOTIFY`, `REQUIRE_APPROVAL`, `NEVER`. Missing/stale identity, policy, consent, budget, approval, journal or kill state fails closed.

## 7. Recovery and reconciliation

Startup validates store/config, loads current registries and kill state, replays unprocessed events, reclaims only expired fenced leases, restores checkpoints/schedules/waits, converts interrupted effects to unknown, reconciles via approved read/status source, resumes safe work, and records recovery trace. Corrupt state blocks outbound actions; it must not bootstrap empty pipeline or consent state.

Reconciliation must establish the specific operation/attempt outcome. Presence of a resource may not prove this attempt created it; absence may not prove it did not. Week 2 handoff says the journal is not wired to Relay and authoritative reconciliation is absent for `repo.ensure`, `issue.create`, `world.discover`, `world.markBuildComplete`, and `world.reportChangeLive`. These outcomes remain unverified/unknown as applicable.

## 8. Delivery integration boundary

Logical adapter operations: pure `preparePilot`; side-effecting `submitApprovedPilot`; read-only `getPilotStatus`; read-only `reconcilePilot` returning evidence-backed completed/failed/not_performed/unknown; and `getDeliveryEvidence` returning refs or unsupported/unknown.

Only mock execution is initially available for simulation/testing. Production adapter remains disabled. Do not invent transport, authentication or completion guarantee. Week 2 handoff records an in-process FactoryFrontDoor, inbound Relay dispatch, optional GET /health, no demonstrated separate-process Week 3 submission interface, unverified authentication at actual Relay dispatch, unintegrated journal and missing authoritative reconciliation. Production enablement requires verified separate-process contract, dispatch-boundary authentication, status authority, duplicate/conflict handling, per-effect reconciliation, timeout/restart evidence and Sim Hours checks. Until then Week 2 production delivery is unavailable/unverified.

## 9. Record ownership in existing components

| ID | Authoritative records / responsibility | Consumer boundary |
|---|---|---|
| A1 | Business plans, task proposals, forecasts/reports requested | Reads A2/B1/B2/B4/C2/D1/D2/B5; no side effects or terms/rule authority. |
| A2 | Goal lifecycle, milestones, forecast assumptions | Uses owner inputs from B1 and sourced outcomes from C2/D3. |
| A3 | Validated AgentDefinition and ContextRecipe versions (recipe authority proposed) | A4 consumes; rejects invalid config. |
| A4 | TaskAttempt, AgentResult, context snapshot, model-call trace inputs | D2 persists, D3 traces; no direct external side effect. |
| A5 | Event intake decisions, work planning, schedule triggers, lease requests | D2 is persistence authority; A6 recovery. |
| A6 | Heartbeat/recovery observations and reconciliation coordination | Reads D2/C7 evidence; blocks unknown, no unsafe replay. |
| B1 | Owner Profile and Rules Registry collection | B4 evaluates; A2 uses supplied goal inputs. |
| B2 | Product, capability and evidence entries | B3/B4/B5/C1/C3-C7 consume by scope. |
| B3 | Rendered offer and exact terms digest | B4/B5/C4/C5/C6 consume. |
| B4 | Policy decisions and deterministic rule evaluation | Every side-effect executor; does not author rules. |
| B5 | Approval requests and decision events | B4/executors verify exact binding. |
| B6 | CEO command intake/result and report projection | Routes commands; never directly mutates adapter. |
| C1 | Sourced prospect discovery candidates | C2 validates/persists; no fabricated facts. |
| C2 | Company/person/opportunity/pipeline projection | C3-C6, A1, B6; single authoritative CRM. |
| C3 | Sourced qualification facts/proposals | C2/D1 accept through validation; cannot contact. |
| C4 | Outbound draft and send attempt/result | B4/D2 gate; C2/C5/D3 consume. |
| C5 | Reply classification, commitment/opt-out proposals | C2/D1/A5; no direct send. |
| C6 | Booking workflow, prepared immutable pilot request | B4/B5/D2/C7; booking confirmation evidence-bound. |
| C7 | Adapter observations/evidence references | D2 journals; A6 reconciles; production disabled. |
| D1 | Memory entries and forget outcomes | Scoped permitted readers/writers; summary non-authoritative. |
| D2 | Durable event/task/attempt/operation/reconciliation/checkpoint/lease and dedupe state | A5/A6/A4/C4/C6/C7; journal authority. |
| D3 | Append-only trace/audit records | All components emit; B6/D4 read; minimize/redact. |
| D4 | Evaluation cases/results and gated learning proposals | Reads D3/owner feedback; cannot self-promote rules/prices. |
| D5 | Model/provider boundary and usage/cost observations | A4 requests; B6/D3/D4 report. |
| D6 | Identity/secrets/runtime/kill-switch state | B6/A4/all executors; no secrets in model context or routine traces. |

Record family flow: B1 owns owner/rule collections; A2 goal state; B2 products; A3 agent/context configuration; source creates event identity and A5 validates while D2 persists; A1 proposes tasks, A5 schedules, A4 executes; B4 decides, B5 approves; D2 journals operations and C7 observes delivery; C2 owns CRM, C4 messages, C5 commitments, A5 follow-ups, C6 calendar/pilot; D1 memory, D3 trace, D4 eval, D5 cost, B6 report. Context recipe authority is proposed under A3 and requires confirmation. This mapping assigns no new component.

## 10. Versioning and compatibility

Envelope and payload use independent semantic versions; producers/consumers declare supported versions. PATCH is wording-only; MINOR is backward-compatible optional addition with evidence; MAJOR changes required fields, meaning, authority, lifecycle, permission or persistence semantics. Unknown fields/enums reject or quarantine, never guess.

Current schemas use record-local 1.0.0. This consolidation is potentially breaking: proposed changed existing payload schemas are 2.0.0; genuinely new record types start at 1.0.0 only after approval. Do not silently reuse current version. Preserve historical records and migration/rollback notes; do not rewrite history. Digest scope includes record type/schema version with canonical payload. Hash does not prove authenticity or approval. Backend, signatures and CI protections remain decisions.

## 11. Assignment traceability and evidence

This mapping is based on repository `REQUIREMENTS_TRACEABILITY.md`, not direct PDF re-verification. It identifies design coverage only.

| Assignment area | Contract coverage | Evidence still required |
|---|---|---|
| 13 operator behaviors: goal, lead/specialists, registries, context/memory, claims, recovery, events/heartbeat, control, delivery, traces/evals/cost, learning, kill | Goal/registry/task/context/memory/policy/operation/delivery/trace/eval/cost/control contracts | Implemented runtime, scoped traces, policy/approval tests, crash/duplicate recovery, repeated evals, measured costs and kill timing. |
| Business products, rules, market, personas, four-week cycle | Product/rule/CRM/message/commitment/follow-up/pilot contracts | Owner-approved facts/evidence, 30+ fictional teams, five difficult personas, script and four-week run. |
| Interim world and admitted scenarios | Existing four groups/25 IDs; CRM and eval records | Named owners, complete world, ≥3 actually admitted scenarios across ≥3 failure categories. |
| Final market run | Delivery boundary and evidence authority | Verified endpoint/auth/status/reconciliation, health/contract/practice and actual graded run records. Production stays disabled before gates. |
| Final artifacts/rubric | Trace/eval/cost/memory/report/claim contracts | Actual files and evidence; repeated pass^k, before/after results, honest gaps; no fabricated figures. |

Documentation does not prove system behavior. Unsupported figures score zero; fabricated figures disqualify; sandbox escape or real personal data can fail control; undisclosed gaps can cap grading. Claims require evidence references.

## 12. Unresolved owner decisions and assumptions

**Owner decisions:** approve envelope/canonicalization/digest/authenticity design; confirm B1 rules ownership and A3 recipe authority; supply goal/measure/target/budget; define products/prices/evidence/pilot scope; identify owner/delegates and command authentication/revocation; approve rules/consent/cadence/channels; set cost ceilings and unknown-cost policy; approve retention/forgetting and minimum audit evidence; choose storage/transaction/fencing/backup/secret guarantees; define authoritative delivery only after Week 2 verification; confirm opportunity lifecycle and calendar/mail evidence authorities.

No prices, goals, approvals, credentials, market facts, provider capabilities or legal retention requirements are invented here.

Assumptions: a logically durable store can eventually provide atomic compare-and-set/transactions (backend undecided); authenticated origin will be available at trust boundaries (mechanism undecided); adapter evidence retains source and authority; test fixtures are fictional; assignment specifics remain sourced through traceability until PDF is directly checked.

## 13. Implementation and verification acceptance criteria

No acceptance is claimed. Later implementation must:
1. Enforce schemas, exclusive task input, conditional fields, digest, identities and references.
2. Test valid/invalid records, unknown fields/enums, duplicate IDs, digest conflicts, timestamps and versions.
3. Test task waiting/resume event, approval expiry/revocation/changed terms, attempts/reconciliation, pause races, leases and restart.
4. Prove fresh identity/policy/consent/approval/kill checks at each side effect; stale snapshots cannot authorize.
5. Keep local acceptance, mock completion, external acknowledgment, authoritative completion, failure and unknown distinct.
6. Test crashes before dispatch, after remote effect/before local persist, continuing work after timeout, lost/delayed response and retry only after authoritative not-performed.
7. Distinguish message redelivery, source event duplicate and domain dedupe behavior.
8. Test three memory scopes, provenance, supersession, opt-out survival, forgetting/redaction and retention.
9. Run provenance-linked repeated evals with before/after and pass^k; regressions block promotion.
10. Verify Week 2 interface/auth/status/reconciliation separately before production adapter implementation or enablement.
11. Record documented, designed, implemented, tested, independently verified, admitted and submitted separately.

## 14. Remaining issues before approval

1. Direct official PDF verification remains open.
2. Existing INTERFACES.md and JSON Schema remain inconsistent until owner-approved coordinated updates; this proposal does not silently supersede them.
3. ContextRecipe authority under A3 requires owner confirmation and document alignment.
4. Opportunity states, calendar/mail evidence authority and storage/fencing/signature/retention mechanisms need decisions before implementation.
5. Week 2 production transport/auth/status/reconciliation remain unverified and disabled.

## 15. Minimum coordinated updates after approval

1. `INTERFACES.md` and `schemas/operator-records.schema.json`: envelope and record schemas.
2. `PERSISTENCE_AND_RECOVERY.md` and `DELIVERY_INTEGRATION.md`: attempt/reconciliation, authorization freshness, delivery evidence and pause races.
3. `COMPONENT_OWNERSHIP.md` and `COMPONENT_SPECIFICATIONS.md`: B1/A2 split, Rules Registry, ContextRecipe authority, A5/D2 boundary.
4. `POLICY.md` and `CONTEXT.md`: fresh authority, consent, forgetting and provenance.
5. `ARCHITECTURE_CONSTITUTION.md`, `ARCHITECTURE.md`, `REQUIREMENTS_TRACEABILITY.md`, `IMPLEMENTATION_PLAN.md`: approved version, dependencies, evidence gates and status.

This is a proposed contract baseline only. Owner approval is required before it becomes canonical; implementation and test evidence are required before behavior is claimed.

