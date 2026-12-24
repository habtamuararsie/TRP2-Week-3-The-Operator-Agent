# Agent handoff template

Every agent-to-agent or conversation-to-conversation transfer must use this packet. Do not rely on pasted summaries or assumed memory. The sender fills unknowns as `UNKNOWN`; it must not invent them. The receiver reads the cited source files and verifies the workspace state before dependent work.

```yaml
handoff_version: "1.0.0"
project_id: "TRP2-WEEK3-OPERATOR"
architecture_id: "TRP3-ARCH-CONSTITUTION-001"
architecture_version: "1.0.0"
architecture_status: "PROPOSED_BASELINE"
manifest_digest: "UNKNOWN"
task_id: ""
sender: ""
receiver: ""
created_at_utc: ""

objective: ""
scope:
  component_ids: []
  requirement_ids: []
  allowed_files: []
  prohibited_files_or_actions: []

authoritative_sources_read:
  - path: ""
    version_or_digest: ""
    relevant_sections: []

upstream_contracts:
  - interface_id: ""
    version: ""
    required_inputs: []
    guarantees: []
downstream_contracts:
  - interface_id: ""
    version: ""
    required_outputs: []
    guarantees: []

workspace_state:
  files_inspected: []
  files_modified: []
  preexisting_changes_preserved: true
  tests_or_commands_run: []
  results: []

design_decisions:
  - id: "ADR-..."
    status: "PROPOSED|OWNER_APPROVED|REJECTED"
    decision: ""
    evidence: []

known_gaps: []
unknowns: []
risks: []
remaining_tasks: []
owner_decisions_required: []
explicit_prohibitions: []
```

## Receiver checklist

1. Confirm project, task, architecture version/status and authority files.
2. Read the entire component specification and exact upstream/downstream interface contracts for assigned IDs.
3. Inspect current workspace state and preserve preexisting changes.
4. Compare requested work to requirement IDs, policy and Week 2 limits.
5. If a contract is unavailable, fields conflict, required evidence is missing, or scope exceeds authority, stop the dependent action and report the exact missing/conflicting input.
6. Do not infer that code means tested, that tests mean independently verified, or that mock behavior means production integration.
7. Return this packet updated with exact file changes, commands/results, evidence, gaps and next owner decisions.
