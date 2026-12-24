# Technical Review — Azure Databricks usage monitoring

## Recommendation and conditions

A limited Analytics pilot is plausible because current Unity Gateway documentation describes usage capture for model services and AI Functions and says records are typically available within minutes. It is not yet proven for NorthBridge. Do not begin tracking until IT verifies workspace/region, rollout, exact request paths, Unity Catalog, permissions and privacy design.

## Pilot verification plan

1. Inventory model-serving endpoints and exact built-in AI Functions used by Analytics, including `invocation_metadata.source` and available `source_details` fields.
2. Confirm Unity Gateway routing, supported region, Unity Catalog, system-table access and staged feature rollout for the actual workspace.
3. Agree with Legal/IT on synthetic or appropriately redacted data, retention, authorized identity access, manager report fields and stop conditions.
4. Enable/confirm usage tracking, then issue uniquely tagged controlled requests for each inventory item and workload (notebook/job/warehouse/compute paths where applicable).
5. Record request event time and first time a matching row is queryable. Repeat across multiple operating periods and workloads, including errors, retries and batch/late arrivals.
6. Calculate median, p95, maximum observed delay, missing-record rate and attribution completeness. These measurements are pilot results only, not a service guarantee.
7. Verify authorized IT identities can inspect required identifiers, and manager accounts see aggregates without individual identifiers or prompt content. Inspect dashboard, query, exports and grants.
8. Store configuration, queries, timestamps, access tests and limitations as evidence; decide at a gate whether native monitoring meets the agreed threshold or a collector merits evaluation.

Acceptance thresholds must be agreed before tests; no numerical thresholds or results are invented here. E6 reportedly does not require a guaranteed SLA, but operational evidence is still required.

## Adversarial review

- **Gateway vs legacy serving:** Usage claims apply to Unity Gateway services. Inventory routes; do not assume all model serving uses Gateway.
- **Freshness:** General system tables are analytical with table-specific availability. Unity Gateway usage says “typically within a few minutes,” warns about batches and new workspaces. This is not real-time or a 15-minute SLA.
- **AI Functions coverage:** Current docs support AI Functions source capture and named metadata, but test every actual function and execution path. Missing row ≠ zero use.
- **Privacy:** Usage metadata is not prompt payload. However, unified traces can include prompt/response spans when enabled. Keep traces outside manager path and test actual reports and exports.
- **Identity:** Principal view filters by endpoint `MANAGE`; table access also depends on Unity Catalog/system grants. Least privilege and client grants remain unknown.
- **Staged rollout:** Release notes warn availability may lag initial release by a week or more. Verify workspace and region.
- **Cost:** Request-level cost is supplementary; stated table coverage is limited. Do not treat cost records as usage completeness.
- **Causality:** No claim that AI caused delivery/margin changes; no valid causal baseline supplied.
- **Money:** CAD 2,000 / CAD 18,000 are internal fictional estimates, not vendor quotes or approvals.
- **Assignment integrity:** No historical checkpoint, client response, Google Doc, test, approval or submission is claimed.

## Open facts

Exact E1–E6 source text, NorthBridge configuration, function inventory, workspace region, rollout status, terms/retention, acceptance threshold, CEO decision and PDF word-limit details require verification from the assignment/client evidence. No external sharing or submission occurred.
