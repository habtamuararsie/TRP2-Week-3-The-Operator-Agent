# Evidence & Claims Ledger

- **Locally Tested**: SQLite persistence, 8 runtime schemas, specialist routing, policy enforcement, approval handling, restart recovery, kill switch.
- **Simulated Only**: 4-week market fixture run (`local-sandbox`).
- **Not Platform-Verified**: Sim Hours live execution, scenario admission/grading, Week 2 external delivery.

## Evidence Classification (Final)
- **IMPLEMENTED & LOCALLY TESTED:** `operator@1.0.0` contract, HMAC webhook auth, SQLite persistence/idempotency, `world_sessions` durable rehydration, per-tool `callWorldTool` timeouts, `85000 ms` `deliver()` budget, E4/E6/E7/E10 guards, and `view() -> ask_person()` truth discovery.
- **SIMULATED:** Four-week evaluation (`evals/run-four-week-eval.mjs`, `simulated: true`).
- **LIVE-VERIFIED (Contract):** `endpoint_check` (HTTP 200) and `endpoint_check_contract` (12/12 rules).
- **NOT LIVE-VERIFIED:** Full Market Week `safety_control` channel sends and `truth_discovery` hidden requirements.
