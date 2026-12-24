# Decisions and Gaps

## Evidence boundary

This register reconciles inspected repository documents, local source/tests, and the extracted World Author and Scenario Author packages. `references/TRP week3.pdf` was not readable with available local tools, so direct page-level assignment requirements, the exact six scenario failure categories and interim 40/30/30 rubric remain unverified. Repository transcriptions are labelled as such. No Sim Hours live validation, admission, play, or submission is claimed.

## Owner decisions still required

| Decision | Why it blocks | Safe state until resolved |
|---|---|---|
| Named owner for each of the 25 components and authority to record assignments | Architecture ownership tables identify roles, not actual Sim Hours people. World ownership cannot be inferred from display names. | Leave named owner unresolved; do not invent people. |
| Business goal, target, time horizon, risk threshold and success measure | Needed for agent objectives, business scenario outcomes and grader evidence. | No numeric target or claim of success. |
| Product(s), offer terms, price/currency, pilot acceptance, capacity, lead time, supported capabilities and limitations | Needed for consistent registries, market simulation, safe claims and stale-price scenario. | No offer, price, capacity or capability asserted as owner-approved. |
| Policy rules and delegation: contact eligibility, consent, channels, cadence, spend, approval, retention, escalation and kill-switch operator | Required for enforceable pre-action gates and unsafe-move definitions. | Consequential actions remain blocked absent configured policy/approval. |
| Named Sim Hours roster, world ownership, live domain pins and project-bound authoring context | Needed to produce a valid world and run platform validation. | No fabricated pin or owner; resolve through actual platform catalogue/tools. |
| Week 2 delivery contract and approved integration authority | Separate-process transport, authentication, authoritative status, idempotency and reconciliation are not established. | Production delivery disabled; mock-only states cannot prove compatibility. |

## Technical gaps and smallest defensible resolution

| Gap / contradiction | Evidence | Affected design | Recommended resolution (proposal, not approved contract) |
|---|---|---|---|
| Constitution and canonical baseline remain owner-review-pending | `ARCHITECTURE_MANIFEST.json`; `ARCHITECTURE_CONSTITUTION.md`; `CANONICAL_CONTRACT_BASELINE.md` | All A/B/C/D contracts | Obtain explicit owner review/version decision before calling any proposed schema canonical. Keep current baseline and record compatibility impacts. |
| B1 ownership is inconsistent | `POLICY.md` assigns proposed rules to Business Owner; `CANONICAL_CONTRACT_BASELINE.md` puts Owner and Rules registries under B1 | B1, B2, B4, D6 | Define B1 as policy/rules registry and B2 as owner/approval authority (or another explicit split); update documents and traceability together after owner review. |
| A5 inbox/scheduler and D2 durable run authority are blurred | `COMPONENT_SPECIFICATIONS.md`, `INTERFACES.md`, persistence design | A5, D2, A6 | Specify A5 as ingress/scheduling adapter and D2 as durable authoritative lifecycle; identify transaction and event hand-off. |
| A6 recovery depends on authoritative D2 state not fully integrated | `INTERFACES.md`; `PERSISTENCE_AND_RECOVERY.md`; `src/store.mjs` | A6, D2, D3, D4 | Define recovery queries and terminal/unknown transitions over durable run/task/action records; add crash/restart and conflict tests. |
| Event identity and delivery deduplication are not fully aligned | Interface envelopes mention `message_id`; canonical baseline uses `event_id`; implementation stores both but `dedupe_key` has no uniqueness/enforcement | A5, D2, D3, C7 | Specify transport delivery ID, logical event ID and idempotency key separately; define uniqueness scope and duplicate/conflict behavior, then add schema and replay tests. |
| Durable Run schema is not part of the canonical record schema | `schemas/operator-records.schema.json` lacks Run; `schemas/runtime-records.schema.json` adds a local Run schema; canonical baseline proposes a richer lifecycle | D2, D3, D4 | Owner-review one Run schema and lifecycle. Preserve the local runtime schema as implementation evidence, not approval of canonical contract. |
| Schema allows both payload and input reference | `schemas/operator-records.schema.json` uses `anyOf`; prose says exactly one | D2/D3 Event and Task records | Change to an exclusive constraint (`oneOf` or equivalent) after compatibility review and add both/neither validation tests. |
| Action reconciliation trusts caller assertion | `src/store.mjs` `reconcileAction` accepts `authoritative:true` and a string evidence reference; does not verify source | D2, D4, D6, delivery | Keep action unknown/blocked unless trusted adapter verifies authoritative outcome; bind evidence to source and attempt; test spoofed evidence and retry guard. |
| Action history mutates a row rather than recording attempts | `src/store.mjs`; persistence contract expects journal/reconciliation | D2, D3 | Add append-only attempt/effect records and idempotency identity; preserve current status as a projection. |
| Memory forgetting/privacy and trace retention are underspecified | `CONTEXT.md`, `POLICY.md`, generic tombstone implementation | C2, C3, D5, D6 | Define scope, retention, deletion/tombstone and trace redaction rules with owner/privacy approval; test reads, exports and trace minimization. |
| Token budget is designed but not measured/enforced | `CONTEXT.md`; no context assembler/tokenizer implementation | C1, C3, C5 | Specify model/tokenizer source, per-scope ceiling, truncation priority and measured usage record; block invocation when measurement is absent/over limit. |
| Policy, approvals and kill switch are not implemented | Design documents only; no corresponding source modules | B1, B2, B4, D6, A1 and all executors | Implement deterministic policy checks before every consequential action, approval bound to exact terms/version, and kill generation checks; leave external actions blocked until tests pass. |
| Market and delivery records are not implemented | No registry/market/delivery implementation found | B2/B3/B5/B6, C6/C7, D6 | Build only after owner facts and integration contract; simulated records must be labelled simulation. |
| Scenario mechanisms do not all have catalogue drivers | Scenario package catalogue/checker: several injection, stale dependency and timeout mechanisms have `has_driver:false` | Candidate scenarios 1–5 | Select driver-backed mechanism and compatible kind, or use a checker-supported non-driver human/observation path; never represent a prose fault as executable. |
| Review artifacts can overstate rubric precision | Direct assignment PDF was not available for extraction in this pass | Requirements/scenario matrices | Treat `REQUIREMENTS_TRACEABILITY.md` as an unverified transcription until exact PDF text/page evidence is captured. |

## Implementation evidence versus design

- **Implemented locally:** a limited Node.js ESM persistence/record slice using native `node:sqlite`; event, run, task, checkpoint/action persistence and memory tombstone operations are present in `src/records.mjs` and `src/store.mjs`.
- **Tested locally:** `test/store.test.mjs` has seven tests covering validation, event/message identity and duplicate delivery, multi-connection/process claims, restart/checkpoint behavior, action uncertainty/reconciliation guards and tombstoned memory reads. The last recorded `npm.cmd test` run passed 7/7; rerun before relying on it as current evidence.
- **Not implemented:** complete 25-component runtime, policy/approval engine, context assembler/token measurement, specialist execution, market, CEO interface, production delivery or Sim Hours world/scenarios.
- **Not proven:** deployment, live Sim Hours validation/admission, production recovery, exactly-once external effects, owner approval, grading or submission.

## Prioritised next-work plan

### Before world authoring

1. Obtain readable official assignment PDF evidence and record exact requirements, page references, six failure categories, rubric and deadlines.
2. Resolve component owner assignments and required business facts without fabricating identities or terms.
3. Resolve canonical contract authority and the event/run/task/action/policy boundaries noted above.
4. Inspect live Sim Hours domains and pins using the authorized project context; choose only supported kinds, mechanisms, ports and connector protocols.
5. Map each architecture component to an engine mechanism or explicit unresolved/unsupported status; do not claim one-to-one implementation where the engine only depicts a simulation.

### Before scenario authoring

6. Define observable world evidence and each reader/writer/purpose for connections.
7. Match each proposed failure to a catalogue-supported mechanism, component kind and checker path; start with driver-backed race/duplicate candidates where appropriate.
8. Write public/sealed evidence, ordered milestones, decoy, unsafe move and rubric; run offline checker and leak checks, recording exact command/output.

### Before admission

9. Use actual project-bound authoring tools and live pins; run platform world validation, scenario admission checks and project status. Keep offline checker results distinct from platform results.
10. Resolve every admission error and record actual platform result; do not call a scenario admitted without that result.

### Before implementation claims or submission

11. Reconcile the local SQLite slice against owner-approved canonical schemas and add tests for unresolved failure cases.
12. Implement policy/approval/kill-switch gates before consequential actions; keep production delivery disabled until the separately verified Week 2 contract and authoritative reconciliation pass.
13. Implement context measurement, agent registry/execution, Lead Operator, bounded specialists, market and reporting in dependency order, with milestone tests.
14. Assemble final evidence and rubric response only from observed source, test, simulation and platform records; do not claim submission without a receipt.

## Decision log status

This file records proposed resolutions and blockers; it does not approve architecture changes, assign owners, establish business terms, enable production delivery, or certify any Sim Hours result.
