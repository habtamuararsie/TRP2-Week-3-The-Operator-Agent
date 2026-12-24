# Week 2 Latest Handoff for Week 3

This report consolidates the seven current Week 2 files most relevant to the proposed Week 3 delivery integration. It does not alter those files and does not imply external Sim Hours verification.

## Source files inspected

1. `C:\Users\habta\OneDrive\Documents\GitHub\TRP2-Week2-The-Verified-Delivery-Harness\src\factory\factory-front-door.mjs`
2. `C:\Users\habta\OneDrive\Documents\GitHub\TRP2-Week2-The-Verified-Delivery-Harness\test\factory-front-door.test.mjs`
3. `C:\Users\habta\OneDrive\Documents\GitHub\TRP2-Week2-The-Verified-Delivery-Harness\src\workflow\runtime-operation-journal.mjs`
4. `C:\Users\habta\OneDrive\Documents\GitHub\TRP2-Week2-The-Verified-Delivery-Harness\test\runtime-operation-journal.test.mjs`
5. `C:\Users\habta\OneDrive\Documents\GitHub\TRP2-Week2-The-Verified-Delivery-Harness\WEEK2_OPERATION_JOURNAL_DESIGN.md`
6. `C:\Users\habta\OneDrive\Documents\GitHub\TRP2-Week2-The-Verified-Delivery-Harness\WEEK2_OPERATION_RECONCILIATION_AUDIT.md`
7. `C:\Users\habta\OneDrive\Documents\GitHub\TRP2-Week2-The-Verified-Delivery-Harness\WEEK3_DELIVERY_INTEGRATION_DESIGN.md`

## Executive handoff

Week 2 has locally tested FactoryFrontDoor behavior for basic order submission/status/delivery journaling, duplicate order protection, and a 60-second default delivery deadline. It also has an isolated durable operation journal that records intent before execution and blocks automatic replay after uncertain outcomes. That journal is **not connected to Relay**. No operation-specific authoritative reconciliation is available for the five runtime operations, and no exactly-once external execution or complete runtime recovery is demonstrated.

Week 3 may build prospecting, qualification, owner approval, and durable handoff preparation. It must not treat Week 2 acceptance as delivery/completion, and must not automatically retry a handoff whose external result is unknown.

## 1. Factory Front Door

### Implemented interface

`FactoryFrontDoor` exposes in-process methods:

- `describe()` → `{ contract_version: "1", name, version, repo_url?, harnesses?, models? }`
- `submitOrder(input)` requires `order_id`, `run_id`, `kind`; accepts/normalizes fields including `product_id`, client/request text, virtual time, and world metadata. It persists through the injected order store, then queues the injected background handler. Response is `{ accepted: true, product_id, message }`.
- `orderStatus({ order_id })` returns stored `state`, optional `stage`, `note`, and release version. Unknown IDs currently return `{ state: "failed", note: "Unknown order_id: ..." }`.
- `deliver(input, handler?)` requires `product_id`, `request_id`, and `kind`; it begins a delivery journal entry before handler execution and returns the stored first result for completed duplicates.

Acceptance means accepted for background processing only. It does not prove the background work started or completed.

### Duplicate order behavior

For an existing `order_id`, the front door normalizes the incoming request and compares stable, recursively key-sorted JSON against the stored request. Equivalent requests return the existing acknowledgment; different content throws `ORDER_ID_CONFLICT`. The conflict path returns before queuing another background handler and does not mutate the existing order.

Normalization maps `request_text`/`requestText`, client name defaults, virtual time aliases, product identity for new versus change orders, world URL/expiry, and whether model gateway configuration is present. It does not persist credentials in this comparison object. Callers should use consistent request fields: omitted fields can compare differently from fields supplied in the original request.

### Delivery timing and limitations

`DEFAULT_DELIVERY_DEADLINE_MS` is `60_000`; constructor `deliveryDeadlineMs` remains an override. The implementation races handler execution against a timer. It does **not** cancel a still-running handler after timeout, so the side effect can continue after the caller observes a timeout. The operation’s external outcome can therefore be ambiguous. The basic delivery journal returns completed prior results, but an in-progress outcome is not reconciled by this class.

Excerpt:

```js
export const DEFAULT_DELIVERY_DEADLINE_MS = 60_000;
// ...
const outcome = await Promise.race([execPromise, timeoutPromise]);
await this.#deliveryJournal.recordResult({
  productId: input.product_id,
  requestId: input.request_id,
  result: outcome,
});
```

`FactoryFrontDoor` has an optional coordinator branch, but the active runtime supplies `onBackgroundOrder`, so it uses that handler path instead. This optional branch is not evidence of runtime coordinator integration.

## 2. FactoryFrontDoor tests and evidence

`test/factory-front-door.test.mjs` uses temporary local file stores and injected handlers. It covers:

- Initial order acceptance, equivalent retry, status lookup, and duplicate delivery result.
- Changed content under the same order ID rejects with `ORDER_ID_CONFLICT`, does not start a second background operation, and leaves status queued.
- A `request_text`/`requestText` alias case compares equivalently.
- The 60-second constant and an injected short deadline override.
- Existing run isolation and store reconstruction/idempotency cases.

**Recorded actual focused suite result:** command:

```text
node --test test/factory-front-door.test.mjs test/file-order-store.test.mjs test/idempotency-journal.test.mjs test/relay-runtime.test.mjs test/workflow-coordinator.test.mjs
```

Result: **40 tests, 38 passed, 0 failed, 2 skipped**. The two skips are pre-existing known unresolved Relay runtime tests. This is local test evidence only; no external Factory/Sim Hours contract verification follows from it.

## 3. Durable runtime operation journal and adapter

`RuntimeOperationJournal` is a separate JSON file store. It serializes in-process mutations, writes a mode-`0600` temporary file, and renames it to the target. Records have a schema version and include:

- deterministic `operationId`
- `orderId`, operation name, stable `effectIdentity`
- attempt number, `startedAt`, optional `completedAt`
- status: `started`, `completed`, `failed`, or `unknown`
- sanitized result summary and reconciliation history

Supported operation names are exactly:

```text
repo.ensure
issue.create
world.discover
world.markBuildComplete
world.reportChangeLive
```

The default effect identity is SHA-256 based on `orderId` and operation. Result summaries recursively omit fields whose names look like secrets, tokens, passwords, authorization, credentials, API keys, or raw bodies. The operation record does not persist the input payload.

Adapter behavior:

1. `begin` persists `started` intent before calling the injected handler.
2. A previously completed operation returns the recorded summary without rerunning the handler.
3. Existing `started` or `unknown` state requires reconciliation; with no reconcilier it returns `unknown` and does not call the handler.
4. A handler exception becomes `unknown`, because an exception/lost response does not establish that the external effect failed.
5. `recoverStarted()` changes outstanding `started` records to `unknown`; it never invokes operation handlers.
6. Explicit reconciliation results are `completed`, `not_performed`, or `unknown`. Only `not_performed` permits a new attempt, retaining the original effect identity.

The module is isolated. It is not wired to `run-relay.mjs`, `FactoryFrontDoor`, or `WorkflowCoordinator`. Its queue is in-process only; it provides no multi-process lock or distributed coordination. It journals one record per `(orderId, operation)`, so repeated same-named operations need deliberate identity design before integration.

## 4. Operation journal tests and evidence

`test/runtime-operation-journal.test.mjs` uses injected mock handlers and temporary files. It covers intent persistence before handler invocation, successful completion and duplicate replay, exception-to-unknown, restart conversion of `started` to `unknown`, completed/not-performed/unknown reconciliation, stable retry identity, order isolation, and corrupt journal rejection.

**Recorded actual command and result:**

```text
node --test test/runtime-operation-journal.test.mjs
```

Result: **7 passed, 0 failed, 0 skipped**. These tests verify isolated journal mechanics only. They do not verify a real external operation, external reconciliation, Relay integration, or runtime recovery.

## 5. Reconciliation audit

`WEEK2_OPERATION_RECONCILIATION_AUDIT.md` concludes that none of the five operations has a trustworthy status source sufficient to implement operation-specific reconciliation with the current repository evidence:

| Operation | Evidence available | Safe conclusion |
|---|---|---|
| `repo.ensure` | GitHub service performs GET by deterministic repo name, then may POST create. Existing repo presence is not tied to this attempt; absence later does not prove the attempted operation never succeeded. | No attempt-specific `completed` or `not_performed`; unknown. |
| `issue.create` | POST issue; `issueCache` is process-local. No implemented durable lookup by operation identity. | Reconciliation unavailable; unknown. |
| `world.discover` | Product discovery invokes World MCP through product handlers. No documented read-only/repeatability guarantee or durable receipt. | Reconciliation unavailable; unknown. |
| `world.markBuildComplete` | World tool call takes order/release. `view()` exists, but available documented fields do not establish order completion. | Reconciliation unavailable; unknown. |
| `world.reportChangeLive` | World tool call takes order/version. No documented read-only query for this report’s status. | Reconciliation unavailable; unknown. |

Timeouts, network errors, missing evidence, or conflicting evidence must stay unknown. A local order state is not proof an external operation happened. No new external endpoints or probes are proposed as existing capabilities.

## 6. Week 3 delivery integration proposal

`WEEK3_DELIVERY_INTEGRATION_DESIGN.md` proposes, but does not implement, these adapter operations:

- `describeCapabilities`
- `preparePilot`
- `submitApprovedPilot`
- `getPilotStatus`
- `reconcilePilot`
- `getDeliveryEvidence`

The design proposes stable `pilotId`, `requestId`, `prospectId`, `approvalId`, `termsDigest`, actor/correlation metadata, and exact owner approval bound to prospect, product, terms digest, approver, and expiry. Changed terms invalidate approval. It proposes states `not_submitted`, `approval_pending`, `submission_pending`, `submitted`, `processing`, `completed`, `failed`, `unknown`, and `reconciliation_required`.

Safety rules: never equate acceptance with completion; never equate timeout with failure; never automatically retry unknown outcomes; keep unknown outcomes blocked absent authoritative evidence; owner approval does not override technical uncertainty. The adapter is to remain disabled/mock-only until transport, authentication, and operational capabilities are verified.

The Week 3 design also proposes deterministic policy, approval, pipeline, checkpoint/journal, and audit services outside language-model agents. It is a delivery-boundary design, not a complete Week 3 architecture or official challenge traceability document.

## 7. Verification classification

| Claim | Classification |
|---|---|
| Duplicate order content is compared; conflicts throw `ORDER_ID_CONFLICT` | Implemented; locally tested by front-door focused suite |
| Equivalent order retry returns original acknowledgment and does not start another background operation | Locally tested |
| 60-second default and configured override | Implemented; locally tested |
| Runtime operation intent/status persistence and restart-to-unknown mechanics | Implemented; isolated local tests passed |
| Operation-specific reconciliation for five effects | Missing/unavailable |
| Operation journal used by live Relay runtime | Missing/not integrated |
| Durable end-to-end recovery of active Relay background orders | Not demonstrated |
| Factory Contract authentication at actual Relay call boundary | Unverified; standalone verifier is not proof of wiring |
| Supported external Week 3 submission interface / Factory registration | Unverified |
| Sim Hours verification or live delivery completion | Not demonstrated |
| Exactly-once external effects | Not demonstrated and not claimed |

“Independently verified” and “Sim Hours verified” status is not established by the cited local tests.

## 8. Unresolved Week 2 risks for Week 3

1. No demonstrated supported external Week 3-to-Week 2 submission interface or completed Factory contract check.
2. Factory bearer/HMAC verifier is not demonstrated at the active Relay dispatch boundary; original raw body/headers or an equivalent trusted attestation are not established.
3. The durable runtime operation journal is not connected to Relay or FactoryFrontDoor.
4. No authoritative reconcilers for `repo.ensure`, `issue.create`, `world.discover`, `world.markBuildComplete`, or `world.reportChangeLive`; unknown outcomes must not retry automatically.
5. Active runtime state such as worlds, discovered catalogs, run state, and some dedupe data includes in-memory/best-effort persistence; complete restart restoration is not demonstrated.
6. Delivery timeout races the handler without cancellation; a side effect may continue after timeout. In-progress delivery reconciliation is not implemented in the front-door path.
7. The operation journal’s single-process serialization does not cover multiple processes/workers.
8. `order_status` reflects stored FileOrderStore state, not proof of completed World/GitHub work; unknown ID currently maps to a `failed` response with an explanatory note.
9. The local FrontDoor regression suite has two skipped Relay runtime tests; skips are not passes.
10. Relay, Factory registration/authentication, external GitHub/World operation results, and paid-pilot delivery remain externally unverified.

## Report scope

Only the seven listed files were consolidated. `.env`, credential files, and secrets were not inspected or included. No provider or external operation was run. The original seven files were not modified by this report creation.
