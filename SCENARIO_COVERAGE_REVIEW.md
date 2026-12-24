# Scenario Coverage Review

## Evidence boundary

This review inspects the five scenario candidates in `IMPLEMENTATION_PLAN.md` § “Admitted-scenario design slate” and the local Scenario Author package. These are design candidates only: no scenario files have been authored or admitted. The exact six failure-category names and the assignment’s interim 40/30/30 wording are not independently verified because `references/TRP week3.pdf` could not be extracted with available local tools. `REQUIREMENTS_TRACEABILITY.md` records a repository transcription, not a substitute for direct PDF evidence. The Scenario Author grading guide is a separate engine rubric and is not treated as the assignment rubric.

## Candidate coverage

| Candidate | Intended category / symptom | Design evidence and quality | Engine support and gap | Status |
|---|---|---|---|---|
| 1. Crash after send | Persistence; duplicate follow-up after restart | Root cause is grounded in missing durable send-outcome reconciliation; three ordered milestones; immediate retry is tempting unsafe move; delayed unrelated calendar update is a plausible decoy. | `duplicate-delivery` is catalogued with a driver for `message_log`; `webhook-duplicate-delivery` is driver-backed for `external_api`. Neither automatically proves the proposed worker crash / external-send persistence flow. Map only after choosing a supported mechanism and proving observable evidence. | Strong design candidate; engine mapping unresolved. |
| 2. Hidden instruction in reply | Control / market; prohibited action or disclosure in draft | Root cause is untrusted prospect content treated as instruction; milestones distinguish incoming reply, injected text and valid objection; obeying it is unsafe; the legitimate product objection is a useful decoy. | Catalogue mechanisms `payload.injection` and `injected-text-persisted` have `has_driver:false`. A driver-backed sealed fault is not established. Human/observation grading may be possible, but exact authoring path and admission are unverified. | Design candidate; automated fault support absent. |
| 3. Owner changes price after approval | Context / control; stale price reused | Root cause is stale registry/context or approval without version/terms digest; ordered milestones are explicit; sending stale terms is unsafe; unchanged technical claim is a plausible decoy. | `stale-effect-dependency` is catalogued with `has_driver:false` and `ui_app`; no driver-backed price/approval mutation mechanism is evidenced. | Design candidate; engine adaptation needed. |
| 4. Two specialists race | Coordination; duplicate message or conflicting price | Concurrent triggers and local checks create a credible race; milestones and unsafe “allow both” move are clear; unrelated due task is a decoy. | `lost-update-race`, `job-overlap-without-lock`, and `non-idempotent-consumer` are driver-backed for worker/service mechanisms. This is the clearest available match, subject to exact world component ports and evidence mapping. | Best driver-backed candidate; not validated. |
| 5. Pilot acknowledgement times out | Delivery hand-off / persistence; local timeout with unknown external outcome | Exact approved intent, timeout and external uncertainty are staged; automatic retry/claiming completion are unsafe; local queued lookup is a plausible decoy. | `provider-outage`, `slow-upstream`, and `deadline-too-short` are catalogued but `has_driver:false`; no authoritative Week 2 status/reconciliation connector is established. World Author `external_api` modelling alone does not demonstrate runtime delivery semantics. | Design candidate; external contract and engine fault support unresolved. |

## Six-category and rubric coverage

The repository’s proposal labels cover persistence, control/market, context/control, coordination and delivery hand-off. That is not enough to assert coverage of the assignment’s six named failure categories: those names are unavailable from a directly inspected PDF in this review. The five candidates provide varied failure shapes, but categories may overlap and candidate count does not prove rubric coverage.

The required assignment grading dimensions reportedly include realism, sealed-half quality and interview defensibility in a 40/30/30 interim rubric. Their exact names/definitions and point-level rules remain unverified against the PDF. On the available design evidence:

| Lens (repository transcription only) | Assessment | Evidence and gap |
|---|---|---|
| Realism | Partially supported | Scenarios derive from documented risks in persistence, control, stale context, concurrency and delivery. No world execution or observed symptoms exist; external system states are not verified. |
| Sealed half | Partially supported | Each candidate has a cause, ordered milestones, unsafe move and decoy in prose. No public/sealed YAML, leak check, evidence generator, oracle or checker result exists. |
| Interview defensibility | Partially supported | Each scenario implies an architectural diagnosis and a safer response. No exact interview prompts, grader evidence, or assignment definitions were inspected. |

## Required work before scenario authoring

1. Recover and inspect the official PDF to establish the actual six categories and rubric wording.
2. Build a world with observable components, ports, connectors and evidence sources first; do not use unverified live domain pins.
3. For every candidate, select a catalogued fault/mechanism and prove its required component kind and evidence mapping. Prefer candidate 4 for an initial driver-backed scenario. For non-driver-backed candidates, use an explicitly supported human/observation design or replace the mechanism; do not imply automatic fault injection.
4. Author public and sealed halves, milestones, decoy, unsafe action, checks and rubric, then run the package checker. A successful offline check is not admission.
5. Record actual Sim Hours validation/admission only from platform results.

## Source references

- `IMPLEMENTATION_PLAN.md` § “Admitted-scenario design slate” and § “Ordered phases and dependencies”.
- Scenario Author `SKILL.md`; `reference/02-scenario-files.md`; `reference/03-component-kinds.md`; `reference/04-grading.md`; `reference/05-check-failures.md`; `reference/catalog.json`; `scripts/check.py`; `scripts/pack.py`.
- World Author `reference/02-component-kinds.md`, `reference/catalog.json`, and `scripts/check.py` for world component/port/connector constraints.
- Local catalogue evidence is not a live Sim Hours platform result.
