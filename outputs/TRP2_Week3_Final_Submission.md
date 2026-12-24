# TRP2: Delivery Challenge — Week 3

**Exercise:** Delivery — Exercise 3  
**Research date used:** December 22, 2026  
**Seven-day window:** December 16–22, inclusive  
**Evidence status:** Vendor claims below are sourced; NorthBridge configuration and test outcomes remain unverified. This is a working submission draft, not a Google Doc or submission record.

## Task 1 — Find what has changed

### Two consequential assumptions

1. **E3 freshness assumption:** The December 10 IT assessment may treat platform usage records as too slow for a 15-minute operational view. On Dec 17, Azure Databricks documented near-real-time Unity Gateway usage records, typically available within minutes. That could make a native Analytics pilot viable. It does not prove NorthBridge is on a supported region/version, that rollout has reached its account, that every record arrives within 15 minutes, or that an SLA exists.
2. **AI Functions coverage assumption:** AI Functions usage tracking was announced Dec 15. The current usage guide says the table captures requests from sources including AI Functions; release notes describe requester, latency/failure, and parse-document page counts. Coverage still depends on the actual functions and execution paths NorthBridge uses. Missing attribution must not be interpreted as zero usage.

### Dated evidence

| Date | Official evidence | Finding and decision relevance |
|---|---|---|
| Dec 17 | [Azure Databricks December release notes](https://learn.microsoft.com/en-us/azure/databricks/release-notes/product/2026/december), Unity Gateway usage entry | `system.ai_gateway.usage` records are typically available within minutes rather than within one hour. Staged rollout applies; no 15-minute guarantee is stated. This qualifies for Dec 16–22. |
| Dec 15 | [Unity Gateway release notes](https://learn.microsoft.com/en-us/azure/databricks/release-notes/unity-gateway/), AI Functions usage tracking | AI Functions usage is recorded, including who ran a function, latency and failures; `ai_parse_document` has succeeded/failed page counts. Material change since Dec 10 but outside the seven-day window. |
| Current page; release date not shown in retrieved page | [Track model usage](https://learn.microsoft.com/en-us/azure/databricks/ai-gateway/usage-tracking), Requirements/Access/Query sections | Requires a Unity Catalog enabled workspace in a supported region. Records are typically available within minutes, but batches can omit newest calls. Account/metastore admins govern access; principal view filters rows by permission to the endpoint (`MANAGE`). |
| Dec 17 | [Unity Gateway cost system table](https://learn.microsoft.com/en-us/azure/databricks/ai-gateway/cost-table) and [release notes](https://learn.microsoft.com/en-us/azure/databricks/release-notes/unity-gateway/) | Request-level cost records are typically available within minutes; coverage described for pay-per-token, external models and AI Query. Cost is not proof of usage coverage, and task-specific AI Function costs must not be assumed covered. |
| Current documentation | [System tables reference](https://learn.microsoft.com/en-us/azure/databricks/admin/system-tables/) | System tables are historical analytical observability, not uniformly real-time. Availability and permissions vary by table. Specific Unity Gateway “typically within minutes” guidance is narrower and does not create an SLA. |

### Task 2 — Question judgment

**Provenance:** The following are Gemini candidate questions supplied during subsequent preparation. They are not verified as the original five AI-generated questions from the timed assignment. No original-question record has been recovered.

#### Five candidate questions, preserved exactly

1. What specific productivity bottleneck or delivery risk in Engineering, Analytics, or Advisory are you trying to solve first, and how will we know within 90 days that usage monitoring solved it?
2. Given that existing telemetry has gaps around latency, coverage, and attribution, what minimum accuracy and freshness bar is required before leadership trusts usage metrics for decisions?
3. Which privacy, contract, and governance constraints—especially around client-restricted accounts and prompt visibility—must be satisfied before any collector is enabled?
4. What is the acceptable total cost of ownership (setup, maintenance, and ongoing cloud spend) relative to the expected savings or margin improvement?
5. If existing tools can cover part of the workload today at lower cost, what concrete trigger would justify commissioning a custom collector instead of phasing adoption?

#### Decisions and evidence-based reasoning

| # | Decision | Reason |
|---|---|---|
| 1 | REFINE | The draft identifies a possible 15-minute visibility need, but NorthBridge's actual latency and business outcome are unverified. The CEO can prioritize the business problem; IT should define and measure the telemetry outcome and test period. |
| 2 | REFINE | The Dec 17 release note says usage records are typically available within minutes, while the usage guide warns batches can omit the newest calls; neither proves NorthBridge performance or a 15-minute SLA. The CEO can set decision tolerance after IT measures freshness, missing records, and attribution. |
| 3 | REFINE | Draft evidence distinguishes usage metadata from prompt/response payloads and notes that traces can contain payloads. NorthBridge permissions and client restrictions are unknown. IT/Legal should establish the constraints; the CEO should decide the acceptable risk boundary. |
| 4 | REFINE | The CAD 2,000 pilot and CAD 18,000 collector amounts are internal estimates, not vendor quotes or approved spending. No savings or margin effect is evidenced. IT should estimate TCO; the CEO should decide whether the investment and uncertainty are acceptable. |
| 5 | REFINE | The draft proposes pre-agreed acceptance criteria, but NorthBridge coverage and latency remain unknown. IT should propose measurable technical triggers; the CEO can decide whether those results justify further investment. |

#### Proposed refined wording (separate from the supplied candidates)

1. Which Engineering, Analytics, or Advisory business problem should the pilot prioritize, and what outcome would leadership consider valuable? IT can define how to measure it.
2. After IT measures freshness, missing records, and attribution, what level of confidence is sufficient for leadership to use the metrics in decisions?
3. After IT and Legal identify applicable client, contract, access, and prompt-handling constraints, what risk boundary must the pilot meet before proceeding?
4. Given IT's TCO estimate and the uncertainty in possible benefits, is the investment acceptable relative to other priorities?
5. What evidence threshold should trigger a decision to fund a custom collector rather than continue or stop phased use of existing capabilities?

No additional N1 question is proposed: these five cover business priority, evidence tolerance, privacy/governance, investment, and the build-versus-phase decision.

**Dated evidence relevant to these questions:** On December 17, 2026, Azure Databricks documented near-real-time `system.ai_gateway.usage` records, typically available within a few minutes; staged rollout and batch delays mean this is not a guarantee. [December 2026 release notes](https://learn.microsoft.com/en-us/azure/databricks/release-notes/product/2026/december). On December 15, 2026, release notes documented AI Functions usage tracking, including who ran a function, latency/failures, and parse-document page counts. This is relevant to the change since the stated December 10 assessment, but it is outside the December 16–22 seven-day window. [Unity Gateway release notes](https://learn.microsoft.com/en-us/azure/databricks/release-notes/unity-gateway/). These are documented vendor capabilities; NorthBridge workspace availability, routing, coverage, and actual latency remain unverified.

**Initial CEO question (≤60 words; drafted as pre-E6 decision framing, historical timing unverified):** With IT’s December 10 assessment indicating usage visibility may miss the 15-minute need, would you authorize a reversible Analytics pilot at the internal CAD 2,000 estimate before committing to the CAD 18,000 custom collector estimate?

**Initial justification (≤60 words):** The new usage tracking may change the build-versus-buy decision, but NorthBridge’s region, rollout, workloads, access controls and actual latency are unknown. A bounded pilot could produce evidence before a larger commitment. The amounts are internal estimates, not vendor pricing or approved expenditure.

## Task 3 — Reconsider after E6

### E6 requirement analysis

| E6 need | Documented capability | NorthBridge availability | Status / test needed |
|---|---|---|---|
| Model-serving requests | Unity Gateway usage table captures model-service requests; usage tracking must be enabled/configured as applicable. | Unknown | **Vendor capability documented; NorthBridge availability unverified.** Inventory endpoints, confirm gateway routing, region and rollout; generate tagged test requests. |
| Built-in AI Functions | Usage guide lists AI Functions as a source; release note reports function identity, latency/failure and parse-document page counts. | Unknown | **Vendor capability documented; NorthBridge availability unverified.** Inventory exact function names/workloads, verify route and per-function fields; missing rows are not zero. |
| Within 15 minutes | Records typically appear within a few minutes; batches may omit newest calls; new workspaces may take longer. | Unknown | **Unverified operationally.** Measure event timestamp to first queryable row across workloads/periods; no guaranteed 15-minute SLA documented. |
| IT-level identity investigation | Usage table access for account admins; `system.ai_gateway_by_principal.usage` filters rows based on endpoint `MANAGE`; system-table grants also apply. | Unknown | **Vendor capability documented; NorthBridge availability unverified.** Verify account/metastore administration, endpoint MANAGE, Unity Catalog grants and least-privilege users. |
| Manager aggregate reporting | Dashboard supports data permissions and scheduled refresh configuration. | Unknown | **Vendor capability documented; NorthBridge availability unverified.** Publish aggregate-only view using a governed service identity; test manager accounts and exported results for identifiers/payloads. |
| Exclude prompt content from manager reports | Usage metadata is distinct from prompt/response payloads. Cost docs say unified traces can include prompts/responses when tracing is enabled. | Unknown | **Unverified until tested.** Do not enable or expose trace payloads in manager path; inspect dashboard/query/export and grants. |
| Cost context | Cost table provides request-level charge components for stated categories, typically within minutes. | Unknown | **Supplementary, not coverage proof.** Check supported workload/cost categories separately; do not infer all AI Function cost coverage. |

### Revised CEO question

**Final message to the CEO (≤60 words):** NorthBridge can either fund a limited Analytics pilot (internal estimate: CAD 2,000) to test native monitoring, or proceed toward a custom collector (internal estimate: CAD 18,000). The pilot is reversible and could avoid a larger build, but may show that native coverage is insufficient. Would you authorize the limited pilot before committing to the collector?

**Hypothetical CEO answer A:** “Yes, if managers never see individual identities or prompt content, and IT can stop the pilot.”  
**Next steps:** IT/Legal define test accounts, data handling, access and stop conditions; run the acceptance plan; return measured results and gaps. This is hypothetical, not a client response.

**Hypothetical CEO answer B:** “No pilot until IT and Legal confirm data handling and the report audience.”  
**Next steps:** Do not enable tracking or expose records. Produce a configuration/permission design and privacy review; return for authorization. This is hypothetical, not a client response.

**Final justification (≤50 words):** E6 makes a native pilot more plausible, but documentation does not establish NorthBridge rollout, workload coverage, measured latency or report privacy. IT should verify technical capability and Legal should review privacy. The CEO alone can choose whether the reversible CAD 2,000 estimate is worth testing before a larger estimated commitment.

## Recommendation

Conditionally recommend the limited Analytics pilot over immediate custom-collector build. Proceed only after IT confirms supported-region/workspace prerequisites and Legal/IT approves data and access design. Acceptance criteria must be set before testing: exact-path attribution; measured median, p95, maximum and missing-record rate; failure/retry coverage; individual access limited to authorized IT; manager outputs contain aggregates only and no prompts or individual identifiers. The pilot is not accepted based on typical vendor timing alone. Change recommendation if required paths are unsupported, coverage/latency fails NorthBridge’s pre-set threshold, or access controls cannot prevent disclosure. The CAD 2,000 and CAD 18,000 figures are internal fictional estimates, not vendor quotations or approvals.

**Not established:** NorthBridge workspace/region, rollout, endpoints/functions, feature enablement, actual latency, access grants, privacy outcome, CEO response, or test results. No causal claim is made about AI improving delivery or margin.

## Sources

- Microsoft Learn, [Track model usage](https://learn.microsoft.com/en-us/azure/databricks/ai-gateway/usage-tracking).
- Microsoft Learn, [Unity Gateway release notes](https://learn.microsoft.com/en-us/azure/databricks/release-notes/unity-gateway/).
- Microsoft Learn, [December 2026 Azure Databricks release notes](https://learn.microsoft.com/en-us/azure/databricks/release-notes/product/2026/december).
- Microsoft Learn, [Unity Gateway cost system table](https://learn.microsoft.com/en-us/azure/databricks/ai-gateway/cost-table).
- Microsoft Learn, [System tables reference](https://learn.microsoft.com/en-us/azure/databricks/admin/system-tables/).
