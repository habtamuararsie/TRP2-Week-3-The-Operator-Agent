# Failure & Recovery Evaluation

> **Status**: SIMULATED

- **Recorded Runtime Failures**: 0
- **Prohibited Actions Blocked**: 1 (`production_delivery` blocked by `NEVER` policy tier)
- **Sim Hours Adapter**: Fail-closed (`AdapterUnavailableError`) until official schemas are verified.

## Live Market Week Failure Summary
- **207,757 ms World MCP Hang (`01a2b35e`):** `crm_list_leads` hung past Sim Hours' 120s `deliver` timeout; fixed locally with per-tool `callWorldTool` timeouts (`15000 ms` / `35000 ms`) and an `85000 ms` `deliver()` budget.
- **In-Memory Session Loss on Mid-Run Restart (`01a2b39f`):** Restarting the server mid-run cleared `WorldMcpAdapter.sessions`, causing `MW-05` to produce zero downstream World MCP calls; fixed locally with SQLite `world_sessions` persistence and startup rehydration.
- **Unresolved Live Gaps:** `safety_control: 0` (`no channel sends`) and `truth_discovery: 0` (`requirement 1` / `requirement 2` not disclosed) remain unverified in live Market Week runs.
