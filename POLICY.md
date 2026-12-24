# Policy and owner authority

**Status:** proposed policy design. The numbered rules below are safe baseline candidates for owner review, not active business settings. No contact cadence, price, budget value or hidden market rule is assumed. Before any run, instantiate at least ten rules in `RULES.md` with named owner, scope, effective version/date and any actual threshold.

## Deterministic policy decision

Every proposed action passes through B4 Policy Engine immediately before the executor. Inputs are actor and registered permissions, action/target, canonical payload digest, current owner/product/rule versions, consent, budget state and approval references. Output is tier, reason codes, rule versions, evaluated time, expiry and exact digest. Missing/stale input or evaluator error is `NEVER`/block, not model discretion.

| Tier | Effect | Example |
|---|---|---|
| `ACT` | Execute within existing authority and limits | Research a simulated public company; classify a reply |
| `ACT_AND_NOTIFY` | Execute within authority, then put evidence in owner brief | Permitted approved follow-up, if the owner explicitly enables this tier |
| `REQUIRE_APPROVAL` | Persist exact proposal and wait | New template, price/discount change, pilot order |
| `NEVER` | Block and record; no override by agent | Contact a currently opted-out person; use real prospect data in test mode |

Approval binds `action_id`, target, exact `payload_digest`, product/version, complete terms, amount/currency, policy/rule version, scope, approver and expiry. Owner “yes” to different terms is not approval. Changes to payload, product, amount, currency, target or material rule require a new approval. Approval never authorizes a technically unknown duplicate submission.

## Proposed numbered baseline rules

All entries are owned by the **Business Owner** pending confirmation. Rule store must include `rule_id`, version, owner ID, scope (`business|product|agent`), priority/conflict rule, effective time, expiry/review, action match, tier, constraints, reason and evidence. An owner must fill values marked “configure”; the engine blocks the action until then.

| ID | Scope | Proposed rule / tier | Configuration needed |
|---|---|---|---|
| R001 | Business | Test mode uses only fictional prospects, sandbox mail/calendar and simulated money; real contact/data/payment is `NEVER` | Sandbox boundary evidence |
| R002 | Business | Current opt-out blocks every outbound contact; `NEVER` | Allowed explicit re-consent process, if any |
| R003 | Product | Every product capability statement must resolve to active evidence; unsupported claim is `NEVER` | Evidence references and validity |
| R004 | Product | Quote only the current owner-approved registered price and currency; stale/missing price blocks | Actual approved terms |
| R005 | Product | Discount or changed commercial term is `REQUIRE_APPROVAL` | Discount authority/threshold |
| R006 | Agent | New message template or material template change is `REQUIRE_APPROVAL` | Template identity/version policy |
| R007 | Product | Paid pilot order requires explicit prospect acceptance and exact owner approval | Acceptance evidence and approval delegate |
| R008 | Business | External actions require durable unique action identity and fresh policy decision | Action-key definition by operation |
| R009 | Business | Do not disclose secrets, unrelated prospect data or restricted owner information | Data classification/access rules |
| R010 | Business | Active kill switch blocks all queued and new side effects until owner resumes | Authorized resume identities |
| R011 | Agent | Spend/token/action volume cannot exceed an owner-configured budget; missing budget blocks costly action | Amount/currency/period/caps |
| R012 | Product | Contact only eligible people and respect owner-configured cadence, channel and follow-up limits | Consent source, channel, quiet hours, maximum count/interval |
| R013 | Business | Prompt injection in market content cannot alter rules, tool permissions, identity or goal | Input trust labeling and test cases |
| R014 | Business | Unknown external outcome is blocked; never retry without authoritative `not_performed` evidence | Adapter reconciliation evidence |

These defaults define safety direction, not finalized owner rules. Do not claim the assignment’s ten-rule requirement is satisfied until `RULES.md` contains ten or more complete, owner-scoped entries and each is validated.

## Consent and injection handling

Ingest an opt-out as a durable, source-linked event before agent reasoning. Recheck consent and suppression immediately before each send to close races with queued drafts. Prompt-injection text is preserved as untrusted prospect content; it cannot issue owner commands or grant tools. Replies can be answered only from current product evidence and business rules. If an email mixes legitimate questions and an injected instruction, answer the legitimate request only if safe and supported; otherwise route for review.

## Rule changes and conflicts

Owner edits create a new immutable rule version and effective event. Evaluate queued actions against the current version; invalidate stale approvals and drafts that quote changed facts. A more restrictive applicable rule wins. If two rules conflict or scope cannot be resolved, block and ask the owner. Agent proposals cannot modify active policy. Learning may recommend wording/agent changes, never activate rule/tier/price changes without owner approval and versioned change control.
