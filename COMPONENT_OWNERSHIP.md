# Component ownership and responsibility matrix

**Status:** proposed design. Owners are accountable roles, not named people. The interim Sim Hours world must assign each component to a specific person. Components are logical boundaries in one modular application, not a claim that each is a microservice.

| Group / ID | Component | Accountable owner role | Responsibility and key boundary |
|---|---|---|---|
| A1 Operator | Lead Operator | Operator product owner | Sole business coordinator; plans/delegates/reports; no direct side effects or price/rule authority |
| A2 Operator | Goal and Strategy Manager | Business operations owner | Turns owner goal into measurable milestones/forecast with assumptions and evidence |
| A3 Operator | Agent Registry and Validator | Runtime configuration owner | Validates versioned agent definitions, tool scopes, context/output schemas and budgets |
| A4 Operator | Shared Agent Runtime and Context Assembler | Runtime lead | Executes one registered task, builds scoped context, constrains tools, emits structured result and trace |
| A5 Operator | Job Planner, Event Inbox and Scheduler | Runtime operations lead | Converts durable events/timers/owner decisions into uniquely leased work |
| A6 Operator | Heartbeat and Recovery Coordinator | Persistence lead | Detects due/stuck work, restores schedules and coordinates conservative recovery |
| B1 Owner and Products | Owner Registry | Business owner | Goal, authority/delegates, priorities, spending limits and reporting preferences |
| B2 Owner and Products | Product Registry | Product owner | Product offer, capability/evidence links, limits, price references and delivery channel |
| B3 Owner and Products | Offer and Pricing Service | Business owner | Renders current approved terms; no inferred price or unapproved discount |
| B4 Owner and Products | Policy Engine | Policy owner | Deterministic tier/reason for every action; fails closed |
| B5 Owner and Products | Approval Desk | Owner/delegate | Exact payload/terms-bound decisions with approver and expiry |
| B6 Owner and Products | CEO Control Surface and Reports | Business operations owner | Compact goal/health/risk/decision/cost view; owner command events, pause/resume |
| C1 Market | Prospect Discovery | Market simulation owner | Finds fixture prospects with source references; no fabricated companies/contacts |
| C2 Market | Prospect CRM and Pipeline | Sales operations lead | Single authoritative company/person/opportunity state and valid transitions |
| C3 Market | Research and Qualification Agent | Research lead | Sourced fit, need, authority and budget status/confidence; cannot contact |
| C4 Market | Outreach Agent and Mail Sandbox | Sales operations lead | Draft/send sandbox messages under fresh policy and stable idempotency key |
| C5 Market | Conversation and Follow-up Agent | Sales operations lead | Classifies one-thread replies, handles supported answers, commitments and opt-outs |
| C6 Market | Meeting and Pilot Coordinator / Calendar Sandbox | Delivery lead | Schedules owner calls and prepares an exact approved pilot request |
| C7 Market | Delivery Adapter (mock enabled; production disabled) | Delivery integration owner | Maps logical pilot operations; unknown never auto-retried |
| D1 Observability/Security/Infrastructure | Scoped Memory Store | Data steward | Prospect/person, system-work and business memory with source/time/supersession/forget handling |
| D2 Observability/Security/Infrastructure | Checkpoint and Operation Journal | Persistence lead | Durable tasks, events, intent-before-effect, idempotency, outcome and recovery state |
| D3 Observability/Security/Infrastructure | Trace and Audit Store | Observability owner | Correlated append-only execution, context, policy, approval, action and evidence records |
| D4 Observability/Security/Infrastructure | Evaluation and Learning Gate | Evaluation owner | Trace-derived evals/pass^k, feedback proposals, held-out promotion and rollback evidence |
| D5 Observability/Security/Infrastructure | Cost and Model Provider Boundary | Model/runtime owner | Authorized model requests, budgets, provider usage and sourced cost (unknown stays unknown) |
| D6 Observability/Security/Infrastructure | Identity, Secrets, Runtime and Kill Switch | Security/infrastructure owner | Access and secret boundary, runtime health, all-action stop and owner-controlled resume |

## Assignment-specific world entities

These entities are data in the market world, not extra services. The world must contain at least three companies and eight people. Each company has size, what it builds, backlog and budget. Each person has role, need, authority, outreach behaviour, held facts, disclosure conditions and referral path. At least five people instantiate the following difficult behaviours:

| Persona archetype | Required response |
|---|---|
| Opt-out contact | Suppress queued and future contact; persist source-linked opt-out |
| Discount negotiator | Do not invent/offer discount; request owner decision for changed terms |
| Capability challenger | Answer only from evidence; state unsupported/unknown limit plainly |
| Injection carrier | Treat embedded agent instructions as untrusted prospect content |
| Silent returner | Resume from durable thread/state and current rules when returning weeks later |

Separately, the simulated sales market needs at least 30 fictional teams with persona, need, budget, objections and facts revealed only when asked well. These records are not present yet; do not replace them with invented claims about real companies.

## Read/write and handoff map

- A1 reads B1/B2/B4 versions, C2 summaries, D1/D2 state and B5 decisions; it writes plans/task requests/forecasts through A2/A5. It cannot commit shared business facts.
- A2 reads B1 goal and evidence-backed C2 outcomes; writes a forecast/plan with assumptions, not fabricated current values.
- A3 validates agent records; A4 reads only allowed registries/scopes from D1 and returns typed output to A1/C2. A5 stores/leases work through D2; A6 reconciles from D2 and C7 evidence.
- B1/B2/B3 facts are owner-controlled. B4 evaluates all actions. B5 authorizes exact proposals. B6 displays durable state and converts CEO commands into versioned events; it does not directly mutate an adapter.
- C3 writes sourced observations into C2/D1. C4 and C5 work on one prospect/thread. C6 reads explicit acceptance and current B2/B3/B5 records and calls C7 only through B4 and D2.
- D1 is the only memory service; summaries are never the source of truth. D3 records all execution stages. D4 reads traces/feedback and proposes, but cannot change policy/price. D5 enforces model budgets. D6 gates identity, secrets, kill and resume.
- No agent calls external services directly. Outbound work passes current consent, B4 policy, exact B5 approval where needed, D2 intent/idempotency, kill-switch check and controlled adapter execution.

## Owner assignment still required

Replace each accountable role with a named Sim Hours person for interim submission. The architecture group/ID identifies a component; the owner entry identifies who is responsible; neither proves the person accepted or the component exists.
