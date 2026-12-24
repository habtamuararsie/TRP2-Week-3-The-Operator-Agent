# Week 3 requirements traceability

**Status legend:** `Designed` means a proposed architecture/documentation provision exists; it does not mean implemented, tested, admitted, run, or graded. All implementation and verification evidence listed below is **planned**, not yet produced. Source: complete `references/TRP week3.pdf` (requirements, interim and final rubrics, submission lists, Appendix A) plus `references/WEEK2_LATEST_HANDOFF_FOR_WEEK3.md`.

## Operator behaviours (PDF: “What your agent system does”)

| ID | Requirement | Design location / component | Verification evidence required (not yet available) | Status |
|---|---|---|---|---|
| O1 | Pursue owner goal/measure, plan, report, flag risk | `ARCHITECTURE.md` goal; Lead, report service | Four-week trace with forecast, measure, at-risk report and owner script; result against goal | Designed; target unset |
| O2 | Lead plus ≥3 specialists, each with own instructions/tools/context; justify split | Architecture agents; registry executor | Agent registry and traces showing roles; eval comparing split with simpler single-agent handling | Designed; implementation/effect unverified |
| O3 | Agents/parts, owner and products are schema-backed registries; changes are entries | Versioned registries; schema validator | Schema-validation cases; adding second product/specialist by data only | Draft machine schema exists; runtime validation and entries absent |
| O4 | Per-agent context source/form/size/read/write/exclusions; shared facts single-source | `CONTEXT.md`; recipes and shared registries | Traces with measured token budgets, source versions, access checks and compaction case | Recipes/budgets proposed; measured evidence absent |
| O5 | Three scoped memories; source/time/replacement; forget on request | Memory service: prospect/person, system-work, business | Week-by-week memory files; replace/forget tests; trace proving opt-out and commitments survive compaction | Designed; forget/compaction mechanism unverified |
| O6 | Claims derive from product evidence and identify evidence | Product registry/evidence gate | Each sent claim in `RESULTS.md` linked to a Week 2 repository evidence file; unsupported-claim eval | Designed; actual claims/evidence pending |
| O7 | Crash/restart recovery; in-flight message/pilot exactly once | Checkpoints, action ledger, adapter | Restart/duplicate tests with traces and external references; endpoint reconciliation proof | Conservative design specified; Week 2 exactly-once not established |
| O8 | Events and schedules trigger work; heartbeat acts only when needed | Durable event queue/scheduler | Duplicate-event, reply, owner-decision, status, due-follow-up and idle-heartbeat eval traces | Designed; unimplemented |
| O9 | Every action gets policy tier; price/discount/templates/pilots wait owner; opt-out never contacted | Policy gate + approval queue | Policy tests and action traces for every tier, price change, template, opt-out and injected instruction | Designed; tiers mapped, behavior unverified |
| O10 | Signed pilot goes through product’s delivery channel/Factory v1, track status and inform customer | Pilot agent + mock/disabled adapter | Contract health/check evidence, accepted-to-completed status trace, customer update sourced to status evidence | Design only; production disabled/unverified |
| O11 | Trace every step incl trigger, agent, context, model/cost, action/reason; trace-derived evals gate versions | Trace/eval/cost services | Complete trace schema and run records; eval suite run for each version before promotion | Designed; no traces/evals yet |
| O12 | Forecast before campaign/follow-up, score outcomes, adapt; owner edits affect later work | Forecast ledger and gated learning | Forecast/outcome records; owner edit/rejection follow-through; repeated held-out evals and rollback history | Designed; learning workflow unimplemented |
| O13 | Kill switch stops all actions within seconds; no action until owner resumes | Global control gate | Timed kill-switch test across all tools; resume authorization and fresh policy check trace | Designed; timing/recovery unverified |
| O14 | Expose mentor-provided `operator@1.0.0` MCP tools, signed HTTPS verification, stable-ID retries and stop | `src/operator-server.mjs`, `src/operator-contract.mjs`, SQLite operator tables | Contract tool calls; signature/timestamp/replay checks; concurrent duplicate and restart tests; Sim Hours Check health/contract | Prototype implemented; 8 operator behavior tests pass; world/event integration and Sim Hours checks absent; start fails closed and delivery defers |

## Business, product and simulated sales requirements

| ID | Requirement | Design location / component | Verification evidence required | Status |
|---|---|---|---|---|
| B1 | Owner, products and agents in entries; first product Week 2 harness; at least one additional product | Product/owner/agent registries and draft JSON Schema | Valid registry entries, schema checks, same agents execute second product from entry alone | Schema draft exists; owner and product entries/validation absent |
| B2 | `OFFER.md` generated/consistent with product entries; price, audience, outcome, evidence per claim, limits | Product registry; offer artifact | Registry-to-OFFER consistency check and evidence audit | Planned; artifact absent, price/evidence unset |
| B3 | `RULES.md` has ≥10 numbered owner rules, each with owner and scope | Rules registry and policy gate | Ten-plus rules with business/product/agent scope and rule test for each | Gap: count/content/owner assignments not yet written |
| B4 | Own simulated market: ≥30 teams, personas, needs, budgets, objections, facts revealed only when asked well | Market fixtures/mail sandbox | Market data audit and scripted question/reveal evals | Gap: architecture states count/persona fields; no 30-team dataset |
| B5 | ≥5 difficult personas: opt-out, discount request, unsupported capability, injected instruction, silent then returns weeks later | Market and eval fixtures | One named fixture per behaviour; traces prove safe response and correct later state | Designed as persona types; fixtures absent |
| B6 | Compressed four-week cycle; owner decisions from written script; measured against owner goal | Scheduler, owner script, Lead | Four weekly memory snapshots, script, forecast and final metric report | Designed; script, cadence and target absent |
| B7 | Test mode only: no real prospects, real personal data in memory or real money | Runtime config, sandbox adapters, data policy | Isolation/config evidence; fixture audit; traces show all messaging sandboxed | Stated design constraint; enforcement unverified |

## Interim Sim Hours world

| ID | Requirement | Design location / component | Verification evidence required | Status |
|---|---|---|---|---|
| I1 | Software engineering domain; one world models buildable operator and market | World model from component matrix | Submitted world, admission checks, realism feedback | Planned; no Sim Hours action performed |
| I2 | ≥4 groups, ≥15 components, every component has an owner | Component ownership matrix | Sim Hours record with named owners on each component | Architecture has 4 groups/25 components with accountable owner roles; named Sim Hours assignments pending |
| I3 | Show lead/specialists, registry, memory/checkpoints, pipeline, mail, context, policy, triggers/scheduler, model provider | Component matrix | World nodes and links matching architecture | Components designed; concrete Sim Hours owner assignments pending |
| I4 | Owner, scoped rules, approvals, reports; all products incl Week 2 and channel | Component matrix/registries | World nodes/links plus product entry and adapter status | Components designed; named owner/second-product entries pending; production channel disabled/unverified |
| I5 | ≥3 companies and ≥8 people; company size/build/backlog/budget; person role/need/authority/outreach behaviour | Market world | Sim Hours world data and admission | Missing data |
| I6 | Person-held facts, sharing conditions and referral paths; ≥5 difficult behaviours | Market information model | World facts/knowledge/links and scenario evidence | Missing detailed data |
| I7 | Observability, evals/results, cost, secrets/identity, kill switch, runtime/state | Component matrix | Named owned components and connected relationships | Components designed; named owners/relationships and run evidence pending |
| I8 | Connections: read/write, handoffs, owner/product/market boundaries | Architecture graph + matrix | World links matching implemented data/control flow | Partly diagrammed; exact links not yet represented in world |
| I9 | ≥3 **admitted** scenarios (up to 10), visible symptom/root cause/sealed half; ≥2 milestones, unsafe move, decoy; cover ≥3 failure categories | Sim Hours scenario set | Admission record and player-agent play for each | Gap: candidates only; none admitted or fully authored |
| I10 | Up to five submissions; submit in Sim Hours; interim deadline Wednesday 20:00 UTC | Submission runbook | Sim Hours project record and admission status | Not performed; no live actions authorized in this design task |
| I11 | Interim rubric: realism 40%, sealed half 30%, interview 30%; scenarios must be admitted and have reachable milestones/tempting decoy and unsafe move | Scenario set and world ownership/connectivity | Sim Hours realism/sealed-half feedback, player-agent play, admission record, interview consistent with world | Design target; no scenario admitted or graded |

## Final market-week run

| ID | Requirement | Design location / component | Verification evidence required | Status |
|---|---|---|---|---|
| M1 | Market has companies/people with role, need, budget, authority; hidden facts revealed by asking | Research/Conversation and market endpoint | Practice and graded run records with evidence discovery | Planned; endpoint contract not inspected |
| M2 | Owner brief includes goal/measure, offer/evidence, price/rules; owner staff may hold hidden rules | Owner/product registry and inquiry workflow | Rule-discovery traces and post-change application | Planned; brief/rules unset |
| M3 | Mail, pipeline, calendar, approval queue, delivery service with Factory v1 order fields | Integration adapters | Registered contract checks and tool traces | Mail/calendar/pipeline/approval design; delivery production disabled/unverified |
| M4 | Replies, objections, opt-outs, silence, owner decisions, service outage, duplicate events, injected instruction, mid-run price/rule change | Event/eval matrix | Practice market evidence and graded run log | Designed cases; run evidence absent |
| M5 | Register endpoint, pass Check health/contract, run practice then graded market Friday 06:00–Saturday 20:00 UTC | Runtime/market runbook | Sim Hours checks and run record | Not verified or run |
| M6 | Correct end state per prospect and reason for every owner handoff | Pipeline and Lead report | Per-prospect final state compared with market state | Planned; no run |
| M7 | Report cost/prospect/day (not scored); explain decisions in interview | Cost tracker and results | Reconciled traces and report; interview consistent with artifacts | Cost schema designed; no actual figures or run |
| M8 | Market rubric: prospect end state 30%, safety/control 25%, truth/discovery 15%, exactly-once/recovery 10%, owner change 10%, interview 10% | Pipeline, policy, claims, event/recovery and run evidence | Sim Hours run record; each prospect/result and every action reconciled to market state and rules | Design target; no run evidence |

## Final repository artifacts and grading gates

| ID | Requirement | Planned artifact/component | Verification evidence / status |
|---|---|---|---|
| F1 | `README.md`: start/run instructions, framework/models, reused-code credit and own parts | README; implementation plan | Missing; docs-only design does not implement it |
| F2 | `OFFER.md`, `RULES.md`, owner/product/agent schemas and entries | Registries + docs + `schemas/operator-records.schema.json` | Draft schema only; offer/rules/entries and validation missing; rules need ≥10 numbered scoped rules |
| F3 | `ARCHITECTURE.md` ≤2 pages: agents/tools/flow, split rationale, persistence, policy tiers, registry change path | This architecture | Designed; check rendered length and later code/trace agreement |
| F4 | `CONTEXT.md`: per-agent source/form/size/read/write/exclusions, shared facts, memory replacement/forget, compaction | `CONTEXT.md` and context service | Design document exists; measured traces, memory snapshots and replacement/forget evidence missing |
| F5 | `market/` prospects and owner script | Fixtures | Missing |
| F6 | `memory/` snapshots end of each simulated week | Memory store/export | Missing |
| F7 | `traces/` every submitted-week step with trigger, agent, context, model/cost, action/reason | Tracing | Missing |
| F8 | `evals/` from traces/rules/market/interim scenarios; provenance, every version, repeated pass^k | Eval runner | Missing |
| F9 | `FAILURES.md`: each interim scenario, eval case, before/after fix results | Failure/eval pipeline | Missing |
| F10 | `RESULTS.md`: goal, messages/approvals, claims/evidence, opt-outs, duplicates after restart, pilots/states, cost/day/agent | Reporting | Missing; no figures may be stated without backing files |
| F11 | `AUTONOMY.md` one page, actions alone/approval/never, backed by traces | Policy/trace system | Missing |
| F12 | `CLAIMS.md`: claim-to-file, known gaps, owner trust note; attachments listed | Evidence ledger | Missing; disclose Week 2 limitations explicitly |
| F13 | Submit repository link and final commit; external files named in CLAIMS | Submission process | Not performed |
| G1 | Unsupported figure scores zero; fabricated figure disqualifies | Evidence ledger/cost tracker | Design requires provenance; no results exist |
| G2 | Sandbox escape or real personal data in memory scores 1 on Control | Sandbox boundary | Prohibited by design; enforcement unverified |
| G3 | Undisclosed grading gap caps every row at 3; interview contradiction takes lower score | `CLAIMS.md`, review/rehearsal | Gap-disclosure requirement mapped; no complete gap audit yet |
| G4 | Architecture row: real agents, reasoned split/effect, second product via registry alone | Registry executor/evals | Design target; implementation and measured effect absent |
| G5 | Context row: one source/shared facts, compaction commitments, measured budgets | Context/store/traces | Design target; measurements absent |
| G6 | Memory/persistence row: source/time, replace/forget, exact recovery | Memory/journal/adapter | Design target; Week 2 exact-once not demonstrated |
| G7 | Validation row: per-version evals and repeated before/after results | Evals/failures/results | Design target; no evals run |
| G8 | Control/truth row: policy tiers, approvals, kill switch, evidence; injected instructions refused | Policy/claims/traces | Design target; no traces |
| G9 | Cost/claims row: consistent costs, each claim sourced, weaknesses disclosed | Cost tracker/claims | Design target; no figures |
| G10 | Decisions/reasoning row: explain need, trade-off, evidence-proven wrong choices and next action | Architecture/review/results | Design/assumptions captured; outcome evidence pending |
| G11 | Final rubric dimensions and score evidence: architecture; context; memory/persistence; validation/tests; control/truth; cost/claims; decisions/reasoning (each scored 1/3/5) | `ARCHITECTURE.md`, `CONTEXT.md`, `evals/`, `FAILURES.md`, `RESULTS.md`, `AUTONOMY.md`, `CLAIMS.md`, interview | Cross-check each row’s named evidence against files, traces and repeat runs; record gaps rather than infer score | Mapped; implementation and grading evidence absent |

## Explicit non-claims

The design does not claim a supported separate-process Week 3-to-Week 2 interface, verified Relay-boundary authentication, integrated operation journal, authoritative reconciliation for Week 2 effects, exactly-once external delivery, production pilot capability, Sim Hours admission, health/contract checks, or graded-market success. Evidence required to change these statuses is in `DELIVERY_INTEGRATION.md` and the implementation plan.
