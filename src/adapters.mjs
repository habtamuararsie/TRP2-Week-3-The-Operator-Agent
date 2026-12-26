import { WorldMcpAdapter } from './world-mcp-adapter.mjs';

export class AdapterUnavailableError extends Error {
  constructor(message) { super(message); this.name = 'AdapterUnavailableError'; }
}

export class LocalSandboxAdapter {
  constructor() {
    this.mode = 'local-sandbox';
    this.capabilities = Object.freeze({
      startSession: true,
      routeEvents: true,
      executeSimulatedActions: true,
      externalReads: false,
      externalWrites: false,
    });
  }

  execute(action) {
    return {
      simulated: true,
      evidence_class: 'synthetic_test',
      action_id: action.action_id,
      action_type: action.action_type,
      payload_digest: action.payload_digest,
      message: 'Local sandbox action recorded; no external system was called.',
    };
  }
}

export class FailClosedSimHoursAdapter {
  constructor() {
    this.mode = 'sim-hours-unconfigured';
    this.capabilities = Object.freeze({
      startSession: false,
      routeEvents: false,
      executeSimulatedActions: false,
      externalReads: false,
      externalWrites: false,
    });
  }

  execute() {
    throw new AdapterUnavailableError('Sim Hours adapter is disabled until its exact registered tool schemas and authentication contract are verified.');
  }
}

export function createAdapter(mode = 'unconfigured') {
  if (mode === 'local-sandbox') return new LocalSandboxAdapter();
  if (mode === 'world-mcp') return new WorldMcpAdapter();
  if (mode === 'sim-hours' || mode === 'unconfigured') return new FailClosedSimHoursAdapter();
  throw new TypeError(`Unsupported operator adapter mode: ${mode}`);
}
