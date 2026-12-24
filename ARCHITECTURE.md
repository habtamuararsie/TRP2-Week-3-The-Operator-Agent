# TRP2 Week 3 Operator Agent

**Design status:** proposed; not implemented or verified. The Week 2 production adapter is disabled. No real prospect contact, personal data, or money is in scope.

## Goal and system shape

The owner sets a measurable four-week goal (initial measure: qualified calls booked; target and horizon remain owner inputs). The operator plans and reports progress and risk. The Week 2 harness is the first product; a second product must run through the same agents using registry data alone. Offer and price are owner-approved facts, never inferred. “Always on” means durable event/schedule processing on an available host, not an endless model loop; if the host is down, work resumes from storage after restart.

```mermaid
flowchart LR
 O[Owner / approvals] --> L[Lead Operator]
 L --> R[Research]
 L --> U[Outreach]
 L --> C[Conversation]
 L --> P[Pilot Delivery]
 E[Durable events / timers / heartbeat] --> X
 R & U & C & P --> X[Shared executor + scoped context]
 X <--> G[Versioned registries + memory]
 X --> M[Model provider]
 X --> Q[Policy / approval gate]
 Q --> A[Durable action ledger + checkpoint]
 A --> S[Sandbox mail / calendar]
 A --> D[Mock delivery adapter]
 A -. disabled .-> W[Week 2 production adapter]
 X --> T[Trace / eval / cost / learning]
```

## Agents, facts and context

One executor runs registry-defined Lead and four specialists: Research/Qualification, Outreach, Conversation/Follow-up and Pilot Delivery. Use deterministic code for routine decisions, shallow agents for bounded classification/drafting, deep agents for multi-step evidence work, and multiple agents only for independent tasks whose evals show a gain. The Lead alone coordinates business decisions. Policy, approvals, scheduling, persistence and side effects stay deterministic services.

Versioned owner, product, rule and agent registries are schema-validated. Product entries own offer/price, evidence-linked claims, limits and delivery channel; new products/agents/rules enter as data. Invalid entries fail closed. Shared facts have one source; actions pin versions used.

Recipes define source, form, budget, read/write scope and exclusions. Lead sees goal/pipeline/decisions; Research sees fit criteria and sourced facts; Outreach sees one eligible prospect and approved offer/evidence; Conversation sees one thread/current rules/evidence; Pilot sees acceptance/exact terms/adapter state. Credentials and unrelated prospects stay out. Prospect/retrieved text is untrusted. A deterministic gate checks every action and memory write.

## Persistence, control and learning

Durable events, schedules, leases and heartbeat wake work; heartbeat acts only on due items. Checkpoints resume runs. Memory scopes are **prospect/person**, **system-work** and **business**, with source/time/supersession and forget handling. Compaction preserves commitments, approvals, opt-outs and unknown outcomes as structured records.

The deterministic policy tiers are **act**, **act and tell owner**, **wait for approval**, **never**. New templates, prices/discounts and pilot orders wait for the owner. Approval binds target, product/version, exact terms digest, amount/currency, approver and expiry; changed terms invalidate it. Opt-outs block contact. Kill switch blocks actions within seconds; owner resume requires fresh policy checks. Unknown external outcomes are never retried automatically.

Record forecasts before campaigns/follow-ups and score outcomes. Owner edits/rejections inform later work. Learning may propose agent/context/skill changes; repeated held-out evals and rollback gate activation. Owner alone changes policy, prices, offer or autonomy.

## Sales, delivery and evidence

Run a compressed four-week sandbox cycle with scripted owner decisions, ≥30 fictional teams and five difficult personas: opt-out, discount request, unsupported-capability request, injected instruction, and silent-then-returning. Each team has need, budget, objections and ask-to-reveal facts. All mail is sandboxed.

Delivery uses a replaceable adapter: mock enabled, Week 2 production disabled. `DELIVERY_INTEGRATION.md` maps Factory Contract v1 without presuming transport/authentication. Normalize status to accepted, processing, completed, failed or unknown; acceptance is not completion. Stable order IDs detect duplicate/conflicting terms. Unknown remains blocked pending authoritative reconciliation.

The CEO sees goal/progress/forecast/risk, evidence-backed decisions, pipeline/pilot status, stuck jobs, heartbeat/recovery, cost and pause/resume—not raw reasoning. Trace trigger, agent/context/version/size, model/cost, policy/owner decisions, action/result and memory writes. Trace/rule/market/interim evals gate versions; report pass^k and before/after evidence. Product claims need Week 2 evidence. Detailed contracts are linked from `ARCHITECTURE_CONSTITUTION.md`; `REQUIREMENTS_TRACEABILITY.md` maps assignment evidence. Nothing is claimed implemented or verified.
