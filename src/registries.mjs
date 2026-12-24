import { readFileSync } from 'node:fs';

function assertFields(obj, fields, label) {
  for (const f of fields) {
    if (obj[f] === undefined || obj[f] === null) {
      throw new TypeError(`Invalid ${label}: missing ${f}`);
    }
  }
}

export function loadRegistries(baseUrl = new URL('../registries/', import.meta.url)) {
  const owner = JSON.parse(readFileSync(new URL('owner.json', baseUrl), 'utf8'));
  assertFields(owner, ['schema_version', 'owner_id', 'version', 'status', 'lineage', 'goals', 'rules'], 'owner registry');
  if (!Array.isArray(owner.rules) || owner.rules.length < 10) {
    throw new TypeError('Owner registry must define at least 10 numbered rules');
  }

  const products = JSON.parse(readFileSync(new URL('products.json', baseUrl), 'utf8'));
  if (!Array.isArray(products) || products.length < 2) {
    throw new TypeError('Product registry must define at least 2 products');
  }
  for (const p of products) {
    assertFields(p, ['schema_version', 'product_id', 'version', 'status', 'lineage', 'offer', 'price', 'capabilities', 'evidence_refs', 'delivery_channel', 'capacity'], `product ${p?.product_id}`);
  }

  const agents = JSON.parse(readFileSync(new URL('agents.json', baseUrl), 'utf8'));
  if (!Array.isArray(agents) || agents.length < 5) {
    throw new TypeError('Agent registry must define all 5 agents');
  }
  for (const a of agents) {
    assertFields(a, ['schema_version', 'agent_id', 'version', 'status', 'lineage', 'role', 'context_recipe', 'policy_tiers'], `agent ${a?.agent_id}`);
    assertFields(a.context_recipe, ['sources', 'included', 'excluded', 'readable_memory_scopes', 'writable_memory_scopes', 'max_bytes'], `context_recipe for ${a.agent_id}`);
  }

  return {
    owner,
    products: new Map(products.map(p => [p.product_id, p])),
    agents: new Map(agents.map(a => [a.agent_id, a])),
  };
}
