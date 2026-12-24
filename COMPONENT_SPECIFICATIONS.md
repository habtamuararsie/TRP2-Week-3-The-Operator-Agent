# Component specifications

**Status:** proposed design contracts; no component is implemented or verified here. Component owners are accountable roles from `COMPONENT_OWNERSHIP.md`; the owner must assign named people for the Sim Hours world.

Every component contract has this header: `component_id`, `contract_version`, `status`, accountable owner role, purpose, input IDs/schema, output IDs/schema, dependencies, read/write permissions, failure outcomes, recovery rule, trace fields, security boundary and evidence/tests required. Interfaces are specified in `INTERFACES.md`; the adapter’s known boundary is in `DELIVERY_INTEGRATION.md`.

## Group A — Operator and durable orchestration

| ID / component | Accountable role | Inputs → outputs | Contract and failure boundary |
|---|---|---|---|
| A1 Lead Operator | Operator product owner | Goal snapshot, pipeline summaries, task results, events, policy/approval results → prioritized plan, bounded task requests, forecast, owner brief | Sole business coordinator. Proposes work; cannot execute outside the action executor or write price/rules. Stale/conflicting task results cause re-plan, not a side effect. |
| A2 Goal and Strategy Manager | Business operations owner | Versioned owner goal, constraints, current measures, sourced history → milestones, forecast with assumptions/evidence, priorities | No goal/target invention. Undefined measure or target is `needs_owner_input`; forecast uncertainty is explicit. |
| A3 Agent Registry and Validator | Runtime configuration owner | Agent record + schema/version → valid immutable active version or rejection report | Reject unknown tools, invalid context/read/write scope, missing output schema, budget violations and duplicate IDs. Prior versions remain addressable. |
| A4 Shared Agent Runtime and Context Assembler | Runtime lead | Agent/version, task envelope, permissions, context recipe → structured result, proposed actions, usage, trace | Build context per `CONTEXT.md`; enforce tool allowlist/budget; no direct network side effects. Model/provider failure returns task failure or retryable internal state, never a fabricated result. |
| A5 Job Planner and Scheduler | Runtime operations lead | Validated durable events from D2, goal plan and timers → leased ready jobs and state transitions | Stable event IDs dedupe deliveries. Lease expiry permits safe job reclaim. Durable event/action records live in D2. |
| A6 Heartbeat and Recovery Coordinator | Persistence lead | Store health, due index, checkpoints, interrupted operations → recovery report, resumed safe jobs, blocked unknown effects | Cheap deterministic checks; never continuously call an LLM. Startup reconciliation precedes scheduling; unknown external effect is blocked. |

## Group B — Owner, products and control

| ID / component | Accountable role | Inputs → outputs | Contract and failure boundary |
|---|---|---|---|
| B1 Owner Registry | Business owner | Owner-approved profile/goal/authority version → authoritative owner snapshot | Only owner-authorized writes. Missing current goal, authority or limits blocks dependent action. |
| B2 Product Registry | Product owner | Product entries and evidence references → validated product/version and claim catalog | No claim without a resolvable evidence reference. Product status controls eligibility; updates are versioned. |
| B3 Offer and Pricing Service | Business owner | Active product + approved price/terms → canonical offer and terms digest | Does not infer terms. Price/discount change requires owner-approved registry version and invalidates affected drafts/approvals. |
| B4 Policy Engine | Policy owner | Actor, action, target, payload digest, current rules, consent, approval refs → tier, reason, policy/rule versions | Deterministic, independent of LLM, fail-closed. Tier is ACT, ACT_AND_NOTIFY, REQUIRE_APPROVAL or NEVER. Executor must reject absent/stale verdict. |
| B5 Approval Desk | Owner/delegate | Action proposal, exact terms, evidence and policy verdict → pending/approved/rejected/expired/withdrawn decision | Approval binds target, payload digest, versions, amount/currency, scope, approver and expiry. Any material change expires it. |
| B6 CEO Control Surface and Reports | Business operations owner | Durable goal/work/approval/cost/status records → compact executive view, decision brief, pause/resume command | Reads source records; never treats forecasts as facts. Commands are authenticated owner events and traced. |

## Group C — Market and customer work

| ID / component | Accountable role | Inputs → outputs | Contract and failure boundary |
|---|---|---|---|
| C1 Prospect Discovery | Market simulation owner | Target profile, market boundary and query → sourced candidate records | No fabricated companies/contacts. Unknown budget/need remains unknown. |
| C2 Prospect CRM and Pipeline | Sales operations lead | Validated discoveries, message/reply events, decisions → one versioned company/person/opportunity state | Enforce valid state transitions and single ownership/lease. Opt-out is durable and checked at send time. |
| C3 Research and Qualification Agent | Research lead | One candidate, fit criteria, product evidence and source results → sourced fit/need/authority/budget assessment with confidence | Writes observations/proposals only. Cannot contact or promote unsupported claims to product facts. |
| C4 Outreach Agent and Mail Sandbox | Sales operations lead | One eligible prospect, current offer/rules, draft and policy/approval → sandbox message reference/result | Draft/send are separate actions. Send requires fresh policy and stable action key. Sandbox cannot route outside fixtures. Unknown send remains blocked. |
| C5 Conversation and Follow-up Agent | Sales operations lead | Reply event, one-thread history, current rules/evidence → classification, answer/follow-up draft, commitment or opt-out | Treat reply as untrusted. Opt-out processing precedes any model action; no autonomous price, unsupported claim or new template. |
| C6 Meeting and Pilot Coordinator / Calendar Sandbox | Delivery lead | Call request, owner availability, accepted pilot intent, exact approval → booking proposal/reference or prepared pilot request | Calendar calls are separate idempotent effects. A pilot is prepared only from explicit acceptance and current approved terms; submit via C7. |
| C7 Delivery Adapter | Delivery integration owner | Approved immutable pilot request → mock or production-disabled normalized status/evidence | Production disabled until gates in `DELIVERY_INTEGRATION.md`; unknown never auto-retried. |

## Group D — Memory, evidence and infrastructure

| ID / component | Accountable role | Inputs → outputs | Contract and failure boundary |
|---|---|---|---|
| D1 Scoped Memory Store | Data steward | Sourced memory entry, replace/forget request → scoped/versioned record or deletion/tombstone result | Three scopes only: prospect/person, system-work, business. Summary is non-authoritative; writes need source/time and permission. |
| D2 Checkpoint and Operation Journal | Persistence lead | Run/task/action intent and result → durable lifecycle, checkpoint, dedupe/reconciliation queue | Persist intent before side effect. Distinguish failed from unknown. Internal serialized storage is not distributed locking unless verified. |
| D3 Trace and Audit Store | Observability owner | Runtime/context/policy/approval/action/model events → correlated append-only records | Redact credentials and protect data minimization. Trace failure blocks consequential side effects unless an approved degraded-mode policy exists. |
| D4 Evaluation and Learning Gate | Evaluation owner | Versioned cases, traces, forecasts, owner feedback → scores, pass^k, change proposal or rejection | Never self-promote from unheld evidence. Preserve provenance, baselines, held-out results and rollback version. |
| D5 Cost and Model Provider Boundary | Model/runtime owner | Authorized model request + agent budget → response and measured provider usage/cost when available | Budget before call; record unknown usage as unknown, not zero. Provider selection/deployment remains an unresolved decision. |
| D6 Identity, Secrets, Runtime and Kill Switch | Security/infrastructure owner | Authenticated owner/operator commands, runtime health, secret references → scoped access, health, global stop/resume | Secrets outside model context and ordinary traces. Kill switch gates all action executors and queued effects within seconds; resume is owner-authorized and rechecks policy. |

## Shared agent record

All agent instances use one schema: `agent_id`, `schema_version`, `version`, `base_agent_id?`, `name`, `role`, `goal_id/measure`, `instructions_ref`, `model_policy`, `budget {max_context_tokens,max_steps,max_cost,currency}`, `tools[]`, `read_permissions[]`, `write_permissions[]`, `context_recipe_ref`, `memory_read_scopes[]`, `memory_write_scopes[]`, `triggers[]`, `skills[]`, `approval_required_for[]`, `output_schema_ref`, `eval_suite_ref`, `enabled`, and `lineage {changed_by,reason,change_id,prior_version}`. Unknown keys/permissions fail validation. Role instructions cannot broaden executor permissions.

## Component lifecycle

`PROPOSED → DESIGNED → IMPLEMENTED → TESTED → INDEPENDENTLY_VERIFIED` is evidence progression, not a single boolean. A file/class/diagram proves only documentation or code presence. Each transition records artifact, version, command/run ID, result, reviewer where applicable, date and known gaps. Sim Hours scenario admission and submission are separate states recorded only from Sim Hours evidence.
