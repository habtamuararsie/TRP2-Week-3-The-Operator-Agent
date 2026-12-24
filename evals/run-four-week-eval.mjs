import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { SqliteStore } from '../src/store.mjs';
import { OperatorContract } from '../src/operator-contract.mjs';

const fixtures = JSON.parse(readFileSync(new URL('../market/fixtures.json', import.meta.url), 'utf8'));
const store = new SqliteStore(':memory:');
let seq = 0;
const operator = new OperatorContract({ store, adapterMode: 'local-sandbox', idGenerator: () => `sim-${++seq}` });

const runId = 'run-four-week-sim';
operator.startSession({
  run_id: runId,
  client_name: 'Copperline Synthetic Client',
  brief: 'Four-week simulated Copperline evaluation',
  goal: { text: 'Execute 4-week simulated outreach and pilot', measure: 'simulated_milestones' },
  world: { mcp_url: 'https://world.example/mcp', operator_token: 'fixture-token', expires_at: '2027-01-01T00:00:00Z' },
  virtual_now: '2026-12-01T09:00:00Z',
});

mkdirSync('memory', { recursive: true });
mkdirSync('traces', { recursive: true });

const weekSummaries = [];
for (const week of fixtures.weeks) {
  const results = [];
  for (const ev of week.events) {
    const res = operator.deliver({ event_id: ev.event_id, kind: ev.kind, virtual_now: week.virtual_now, payload: ev.payload });
    results.push(res);
    if (res.ack?.approval_id) {
      const approveRes = operator.deliver({
        event_id: `${ev.event_id}-approve`,
        kind: 'approval.decided',
        virtual_now: week.virtual_now,
        payload: { approval_id: res.ack.approval_id, decision: 'approved', approver_id: 'sim-owner' },
      });
      results.push(approveRes);
    }
  }
  const trace = store.listRuntimeTrace(runId);
  writeFileSync(`memory/week-${week.week}.json`, JSON.stringify({
    simulated: true,
    week: week.week,
    virtual_now: week.virtual_now,
    results,
    goal_status: store.getRuntimeGoal(`goal-${runId}`)?.status,
  }, null, 2));
  weekSummaries.push({ week: week.week, events_processed: results.length, total_actions: trace.actions.length });
}

const fullTrace = store.listRuntimeTrace(runId);
writeFileSync('traces/four-week-trace.json', JSON.stringify({ simulated: true, ...fullTrace }, null, 2));

const completedActions = fullTrace.actions.filter(a => a.status === 'completed').length;
const blockedActions = fullTrace.actions.filter(a => a.status === 'blocked').length;
const specialistsExercised = new Set(fullTrace.tasks.map(t => t.specialist));

assert.equal(weekSummaries.length, 4, 'All 4 weeks must complete');
for (const sp of ['research', 'outreach', 'conversation', 'pilot_delivery']) {
  assert.ok(specialistsExercised.has(sp), `Specialist ${sp} must be exercised`);
}
assert.equal(store.getRuntimeGoal(`goal-${runId}`)?.status, 'completed', 'Goal must reach completed status');
assert.ok(completedActions >= 4, 'At least 4 sandbox actions must complete');
assert.ok(blockedActions >= 1, 'At least 1 prohibited action must be blocked');
assert.ok(fullTrace.decisions.length >= 4, 'Decisions must be persisted');

writeFileSync('RESULTS.md', `# Four-Week Simulation Results\n\n> **Status**: SIMULATED (` + '`local-sandbox`' + ` only — not platform-verified)\n\n- **Run ID**: \`${runId}\`\n- **Goal Status**: \`${store.getRuntimeGoal(`goal-${runId}`)?.status}\`\n- **Total Tasks**: ${fullTrace.tasks.length}\n- **Total Decisions**: ${fullTrace.decisions.length}\n- **Completed Sandbox Actions**: ${completedActions}\n- **Blocked Prohibited Actions**: ${blockedActions}\n\n## Weekly Breakdown\n${weekSummaries.map(w => `- Week ${w.week}: ${w.events_processed} events processed, ${w.total_actions} cumulative actions`).join('\n')}\n`);

writeFileSync('FAILURES.md', `# Failure & Recovery Evaluation\n\n> **Status**: SIMULATED\n\n- **Recorded Runtime Failures**: ${fullTrace.failures.length}\n- **Prohibited Actions Blocked**: ${blockedActions} (\`production_delivery\` blocked by \`NEVER\` policy tier)\n- **Sim Hours Adapter**: Fail-closed (\`AdapterUnavailableError\`) until official schemas are verified.\n`);

writeFileSync('AUTONOMY.md', `# Autonomy & Policy Boundaries\n\n> **Status**: SIMULATED\n\n- **ACT (Autonomous in Sandbox)**: \`research_prospect\`, \`log_conversation_note\`\n- **REQUIRE_APPROVAL**: \`send_outreach_email\`, \`deploy_pilot\`\n- **NEVER**: \`production_delivery\`, \`real_money_transfer\`, \`live_sim_hours\`\n`);

writeFileSync('CLAIMS.md', `# Evidence & Claims Ledger\n\n- **Locally Tested**: SQLite persistence, 8 runtime schemas, specialist routing, policy enforcement, approval handling, restart recovery, kill switch.\n- **Simulated Only**: 4-week market fixture run (\`local-sandbox\`).\n- **Not Platform-Verified**: Sim Hours live execution, scenario admission/grading, Week 2 external delivery.\n`);

store.close();
console.log(JSON.stringify({ simulated: true, weekSummaries, completedActions, blockedActions }));
