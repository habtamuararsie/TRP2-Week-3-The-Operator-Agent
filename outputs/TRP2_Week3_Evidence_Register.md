# Evidence Register — TRP2 Delivery Challenge Week 3

Research date used: 2026-12-22. Window: 2026-12-16 through 2026-12-22 inclusive.

| Claim | Source and section | Date | Status | Establishes | Does not establish |
|---|---|---|---|---|---|
| Gateway usage table covers model services and AI Functions sources | Microsoft Learn, [Track model usage](https://learn.microsoft.com/en-us/azure/databricks/ai-gateway/usage-tracking), intro | Retrieved 2026-12-22; page publication date not identified | VERIFIED as vendor capability | Requests from model services and sources including AI Functions are captured | NorthBridge use, enabled state, complete function/path coverage |
| Usage typically appears in minutes; latest calls may be missing due to batches | Same, Query the usage table | Retrieved 2026-12-22 | VERIFIED as qualified vendor statement | Typical timing and caveat | SLA or NorthBridge p95/max delay |
| Region and Unity Catalog are prerequisites | Same, Requirements | Retrieved 2026-12-22 | VERIFIED | Supported-region workspace and Unity Catalog required | NorthBridge meets either prerequisite |
| Principal view filters rows by endpoint MANAGE permission | Same, Access | Retrieved 2026-12-22 | VERIFIED | View row filtering condition and admin roles | Correctly configured client grants |
| AI Functions usage metadata includes who, latency and failures; parse-document page counts | [Unity Gateway release notes](https://learn.microsoft.com/en-us/azure/databricks/release-notes/unity-gateway/), Dec 15 entry | 2026-12-15 | VERIFIED | Announced capability and stated fields | All functions/workload routes or client rollout |
| Near-real-time usage tracking is within date window | [December release notes](https://learn.microsoft.com/en-us/azure/databricks/release-notes/product/2026/december), Dec 17 entry | 2026-12-17 | VERIFIED | Release note date and feature claim (confirm specific entry in page) | Deployment to NorthBridge; guaranteed timing |
| Gateway cost table has request-level information and typical minutes timing | [Cost system table](https://learn.microsoft.com/en-us/azure/databricks/ai-gateway/cost-table) | Retrieved 2026-12-22; page date not identified | PARTIALLY VERIFIED | Schema, join keys and described cost coverage | Complete AI Function cost coverage or client availability |
| General system-table freshness differs by table | [System tables reference](https://learn.microsoft.com/en-us/azure/databricks/admin/system-tables/) | Retrieved 2026-12-22 | VERIFIED | Tables are analytical/historical and have varying availability/permissions | Contradiction with table-specific qualified near-real-time guidance; reconcile as table-specific behavior |
| Prompt payload can be excluded from manager report | Usage metadata docs and cost docs | Retrieved 2026-12-22 | PARTIALLY VERIFIED | Usage table is metadata; cost docs note traces may capture content | Client configuration/report behavior; requires configuration and leakage tests |

## Conflicting documentation note

Older/search-indexed statements that task-specific AI Functions are absent conflict with current usage-tracking docs and Dec 15 release notes. The current docs explicitly state AI Functions as a source and list specific function metadata. Preserve the conflict; resolve by checking current table schema and controlled workload tests. Do not infer universal coverage.

## Assignment source status

The user-selected authority is `references/TRP week3 delivery challenge.pdf`, described in the supplied addendum as a five-page “TRP2: Delivery Challenge - Week 3 / Delivery - Exercise 3”. Its local contents were not independently extracted in this work, so assignment-specific figures, E1–E6 exact wording and word limits are based on user-provided addendum, not direct PDF inspection.
