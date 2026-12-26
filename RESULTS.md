# Four-Week Simulation Results

> **Status**: SIMULATED (`local-sandbox` only — not platform-verified)

- **Run ID**: `run-four-week-sim`
- **Goal Status**: `completed`
- **Total Tasks**: 5
- **Total Decisions**: 9
- **Completed Sandbox Actions**: 4
- **Blocked Prohibited Actions**: 1

## Weekly Breakdown
- Week 1: 3 events processed, 2 cumulative actions
- Week 2: 2 events processed, 4 cumulative actions
- Week 3: 2 events processed, 5 cumulative actions
- Week 4: 1 events processed, 5 cumulative actions

## Live Market Week Graded Runs (Honest Evidence)
- **Graded Run 1 (`01a2ada2-2ccc-741e-9c41-49f437c48e56`):** Score **23/100** (15/22 cases correct).
- **Graded Run 2 (`01a2b35e-46a8-76ee-a03a-2e64fa376f83`):** Score **1/100** (0/22 correct; `crm_list_leads` hung 207,757 ms and Cloudflare tunnel dropped).
- **Graded Run 3 (`01a2b39f-0d29-7064-a5bc-0ccc01f2e164`):** Score **22/100** (`end_state: 33` — 14/22 correct, `exactly_once: 99`, `safety_control: 0` due to `no channel sends`, `truth_discovery: 0`).
- **Four-Week Simulated Evaluation (`evals/run-four-week-eval.mjs`):** Exit code `0` (`simulated: true`, `completedActions: 4`, `blockedActions: 1`, `cost: NOT MEASURED`).
