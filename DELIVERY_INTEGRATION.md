# Delivery integration design

**Status:** design only. No Week 2 interface is enabled from this workspace. The Week 2 handoff report is the source for the facts below; do not read this document as evidence of working integration.

## Adapter boundary

The operator calls a replaceable `DeliveryAdapter` abstraction. It has a simulation mock and a production implementation behind a configuration gate. The mock is the only enabled implementation initially. Production selection must fail closed unless explicit readiness flags are set after separate-process transport, authentication at the actual Relay dispatch boundary, status tracking, and authoritative reconciliation are verified. No transport or auth mechanism is assumed here.

Logical operations:

| Operation | Purpose | Side effect |
|---|---|---|
| `describeCapabilities` | Return verified contract/version, supported product/order kinds and evidence limitations | No |
| `preparePilot` | Validate required fields and create a canonical immutable request | No external submission |
| `submitApprovedPilot` | Submit only a valid request with a current exact-terms owner approval | Yes |
| `getPilotStatus` | Read reported status for a known order | Read-only if the channel confirms that property |
| `reconcilePilot` | Resolve ambiguous prior submission from authoritative evidence | Read-only; never resubmits |
| `getDeliveryEvidence` | Fetch completion evidence for customer updates/claims | Read-only if supported |

Every operation carries stable `order_id`, `request_id`, `product_id`, exact `terms_digest`, approval identity, and correlation/run identity as applicable. Payload fields beyond those documented below are not presumed accepted by Factory Contract v1. Secrets stay in the transport boundary and out of model context, traces and memory.

## Factory Contract v1 mapping

The PDF names the Week 2 delivery channel as Factory Contract v1 `submit_order` and `order_status`. The handoff report records an **in-process** `FactoryFrontDoor` with `submitOrder(input)` and `orderStatus({order_id})`; this is not proof that a separate-process Week 3 client can call it.

| Operator adapter | Contract mapping | Verified detail / limit |
|---|---|---|
| `submitApprovedPilot` | Intended semantic mapping to `submit_order`; internal camelCase may map only after the actual endpoint schema is confirmed | In-process `submitOrder` requires `order_id`, `run_id`, `kind`; accepts/normalizes more fields. Returns `{accepted:true, product_id, message}`. Acceptance means queued for background processing, not started or completed. No external transport established. |
| `getPilotStatus` | Intended semantic mapping to `order_status` | In-process `orderStatus({order_id})` returns stored state/stage/note/release version. The store is not proof of external GitHub/World completion. Unknown ID currently presents as `failed` plus note; normalize this to adapter `unknown`, not terminal failure. |
| Duplicate handling | Preserve stable `order_id`; canonical same payload may return existing ack; changed payload must conflict | The local front door compares normalized stable JSON; changed content throws `ORDER_ID_CONFLICT` before another handler is queued. This behavior is locally tested only. Caller normalization must be consistent. |
| Delivery completion | No direct mapping established | The front-door deadline defaults to 60 seconds and races the handler without cancellation; work can continue after timeout. In-progress delivery reconciliation is absent. |
| Authentication | None specified | Factory authentication at actual Relay dispatch is unverified. Do not invent bearer/HMAC/client credentials or claim validation. |

The independent Week 2 operation journal supports `repo.ensure`, `issue.create`, `world.discover`, `world.markBuildComplete`, and `world.reportChangeLive`; the handoff says it is not wired to Relay runtime. No operation-specific authoritative reconciliation exists for these effects. It must not be treated as the operator’s order-status oracle.

## State model and safety

Internal normalized states:

| State | Meaning | Allowed transition |
|---|---|---|
| `accepted` | Channel acknowledged receipt only | `processing`, `completed`, `failed`, `unknown` |
| `processing` | Authoritative status says work is underway | `completed`, `failed`, `unknown` |
| `completed` | Authoritative delivery evidence confirms completion | Terminal |
| `failed` | Authoritative terminal evidence confirms non-completion/failure | Terminal; new owner-approved order may be considered |
| `unknown` | Timeout, lost response, missing/conflicting status or non-authoritative evidence | Remains blocked until authoritative reconciliation |

`accepted` must never be shown as `completed`. A local queued order is not proof of work. Missing order, timeout, connection failure, ambiguous response, or contradictory status means `unknown`. Do not automatically retry an `unknown` order. No owner approval can override technical uncertainty.

Order identity is deterministic and immutable for a pilot. Same identity + same canonical terms is a duplicate lookup; same identity + different terms is a conflict and never overwrites the original. A terms change requires a new approval and, only after a known prior outcome or explicit safe resolution, a new identity. Record a durable intent before any call and the response/reference immediately after. On restart, reconcile first; if reconciliation is unavailable, stay `unknown` and request operator/owner attention without resubmitting.

## Readiness gates

Production remains disabled until evidence exists for each gate:

1. Supported separate-process Week 3 submission interface and exact request/response schemas.
2. Authentication verified at the actual Relay dispatch boundary, with secret handling specified.
3. Authoritative status source distinguishes accepted, processing, completed and failed.
4. Attempt-specific duplicate detection and conflict behaviour verified end to end.
5. Reconciliation for every side effect, including all five Week 2 runtime operations, or a documented permanent unknown/manual resolution path.
6. Timeout/restart tests demonstrate conservative recovery; no claim of exactly-once without evidence.
7. Sim Hours Check health, Check contract and practice market evidence for the registered Week 3 endpoint.

Until all applicable gates pass, run only the mock adapter; report Week 2 handoff and delivery as unavailable/unverified. Do not alter the Week 2 repository as part of this design.
