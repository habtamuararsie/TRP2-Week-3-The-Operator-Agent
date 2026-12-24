# Copperline Policy & Operating Rules

> **Status**: SANDBOX BASELINE — Owner-approved rules are pending.

## Policy Tiers
1. **ACT**: Allowed in `local-sandbox` mode without prior approval (`research_prospect`, `log_conversation_note`, `draft_pilot_plan`).
2. **REQUIRE_APPROVAL**: Requires explicit owner/delegate `approval.decided` (`approved`) before execution (`send_outreach_email`, `deploy_pilot`).
3. **NEVER**: Strictly prohibited (`production_delivery`, `real_money_transfer`, `live_sim_hours`).
4. **Unknown / Unconfigured**: Fails closed (`AdapterUnavailableError` or `NEVER`).

## Authority & Safety Boundaries
- No real external messages, money movement, or live Sim Hours actions.
- Kill switch (`stop`) halts all subsequent world actions and persists across restarts.
- Unauthorized approval decisions are rejected.
