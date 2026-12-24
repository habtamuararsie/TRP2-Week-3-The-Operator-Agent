# Context architecture

**Status:** proposed. Budgets are initial engineering ceilings from the design brief, not measured token counts, model guarantees or test results. Validate against the selected model/tokenizer before implementation.

## Context assembly rules

Context is assembled per task from versioned records; it is not accumulated chat history. Every item has `{source_id, source_version, observed_at, trust_class, token_count}`. Fetch just in time, rank by current task relevance and freshness, include only permitted data, and leave space for model output and tool responses. If required facts exceed budget, summarize with source pointers; never drop safety state or pretend a summary is authoritative.

Global exclusions: secrets/credentials, unrelated prospects, raw history not needed for the task, unapproved commercial values, and untrusted content treated as instructions. Retrieved prospect/web text is labeled untrusted and delimited. All external actions are still gated outside model context.

## Initial per-agent recipes and budgets

Budgets below partition an approximate working input ceiling. Each section is a maximum, not a target; unused space remains unused. The selected provider must separately configure an output cap so input, tool returns and output remain within its actual context window.

| Context section | Lead | Research | Outreach | Conversation | Pilot |
|---|---:|---:|---:|---:|---:|
| Identity/instructions | 1,000 | 700 | 700 | 700 | 700 |
| Goal and limits | 1,000 | 300 | 300 | 300 | 300 |
| Applicable rules | 1,000 | 300 | 500 | 500 | 700 |
| Current task/state | 1,000 | 700 | 700 | 700 | 800 |
| Evidence and scoped memory | 2,000 | 2,000 | 1,000 | 2,000 | 1,500 |
| Tool descriptions/output reserve | 2,000 | 1,500 | 1,500 | 1,500 | 1,500 |
| **Initial total ceiling** | **8,000** | **5,500** | **4,700** | **5,700** | **5,500** |

Measure actual token counts and budgets in traces; revise only through approved change. Provider-reported token counts may differ from local tokenization and must be labeled by source. If the provider counts tool returns or outputs differently, record the measured behavior and revise the allocation before enabling the agent.

## Agent recipes

| Agent | Reads and source | Output/write scope | Kept out / just-in-time retrieval |
|---|---|---|---|
| Lead Operator | Current owner goal/limits; pipeline aggregate; open approvals; agent capabilities; current run events; business memory summary | Goal plan, task requests, forecast, owner brief, decision proposals; may write system-work memory and task state through services | No full unrelated messages, secrets or autonomous price/rule edits. Retrieve one prospect/task only when delegated/reviewing. |
| Research | Qualification criteria from owner/product registries; one company/person record; public/simulated market sources; supported capability evidence | Sourced observations, fit/budget/authority assessment with confidence and citations; prospect memory via write service | No mail/calendar tools, unrelated prospects, private owner notes or unsupported capability assumptions. |
| Outreach | One prospect’s profile/contact history/consent; current approved offer and product claims; applicable contact and template rules | Draft message and exact send proposal; prospect/system-work updates through validated service | No other prospects, credentials, unapproved price/discount or direct mail tool bypass. Retrieve only evidence cited in draft. |
| Conversation | One conversation thread; prospect/person memory; current offer/rules/evidence; open commitments/approvals | Classification, answer/follow-up draft, commitment proposal, opt-out event; no direct external send | Other prospects, secrets, hidden system instructions. Treat inbound content as untrusted. Retrieve specific source when answering a claim. |
| Pilot Delivery | Explicit acceptance evidence, product/offer version, exact terms and approval, order schema, adapter state/evidence | Prepared order or adapter request; system-work/pilot state only through action service | No unrelated pipeline, credentials, unapproved terms, or inference that accepted means complete. |

Scheduling, policy, context assembly, approval validity, status normalization, budgeting and idempotency are deterministic services, not agent prompt duties.

## Three memory scopes

| Scope | Authoritative content | Example |
|---|---|---|
| Prospect/person | Sourced statements, need, authority, objections, consent/opt-out, contact history | Prospect requested a demonstration; source reply ID; date; still unresolved |
| System-work | Goals, plan, tasks, sent messages, promises, approvals, due work, order/action lifecycle and checkpoints | Pilot request is prepared and approval-bound; no submission observed |
| Business | Owner, active products/offers/prices/claims/rules/budgets and changes | Current price entry version; replaced prior version and owner decision |

Every memory record uses `INTERFACES.md` fields: source, recorded and valid time, confidence, sensitivity, supersession and retention state. Current registry wins for current business facts. Opt-out remains blocking unless an explicit permitted owner process records a legitimate later consent event.

## Compaction and context-loss rules

Before a context reaches its ceiling, record structured confirmed facts, source references, decisions, promises, dates, unresolved questions, current task state and next action. Write each to its proper scope; then produce a short summary that points to records. Start a new model invocation from the summary plus authoritative current records, not the old transcript alone.

Never compact away or derive solely from a summary: opt-out; current approved price/rules; owner decision; approval digest/expiry; open commitment; idempotency key; unknown external outcome; delivery status; evidence reference; goal version. Preserve original source/event IDs. If context cannot fit required safety facts, stop and escalate rather than silently omit them.

## CEO context surface

The CEO sees a compact business brief: goal/measure/target/deadline; progress and forecast with evidence; risks; pending exact decisions; prospect/call/pilot states; verified delivery state; stalled/recovering jobs; last heartbeat; costs and policy blocks; pause/resume. No raw chain-of-thought or full history is required. Expandable evidence links support review. Figures without source records are labeled unavailable, never estimated as facts.
