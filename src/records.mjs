import { readFileSync } from 'node:fs';

const canonical = JSON.parse(readFileSync(new URL('../schemas/operator-records.schema.json', import.meta.url), 'utf8'));
const runtime = JSON.parse(readFileSync(new URL('../schemas/runtime-records.schema.json', import.meta.url), 'utf8'));

function typeMatches(value, type) {
  if (Array.isArray(type)) return type.some(t => typeMatches(value, t));
  return ({ object: value !== null && typeof value === 'object' && !Array.isArray(value), array: Array.isArray(value), string: typeof value === 'string', integer: Number.isInteger(value), number: typeof value === 'number' && Number.isFinite(value), boolean: typeof value === 'boolean', null: value === null })[type] ?? true;
}

function check(value, spec, root, path) {
  if (spec.$ref) return check(value, root.$defs[spec.$ref.split('/').at(-1)] ?? {}, root, path);
  const errors = [];
  if (spec.anyOf && !spec.anyOf.some(s => check(value, s, root, path).length === 0)) errors.push(`${path} does not satisfy anyOf`);
  if (spec.oneOf && spec.oneOf.filter(s => check(value, s, root, path).length === 0).length !== 1) errors.push(`${path} does not satisfy exactly one oneOf branch`);
  if (spec.allOf) for (const s of spec.allOf) errors.push(...check(value, s, root, path));
  if (spec.if && (check(value, spec.if, root, path).length === 0) && spec.then) errors.push(...check(value, spec.then, root, path));
  if (spec.if && (check(value, spec.if, root, path).length !== 0) && spec.else) errors.push(...check(value, spec.else, root, path));
  if (spec.type && !typeMatches(value, spec.type)) return [`${path} must be ${Array.isArray(spec.type) ? spec.type.join('|') : spec.type}`];
  if (Object.hasOwn(spec, 'const') && value !== spec.const) errors.push(`${path} must equal ${JSON.stringify(spec.const)}`);
  if (spec.enum && !spec.enum.includes(value)) errors.push(`${path} must be one of ${spec.enum.join(', ')}`);
  if (typeof value === 'string') {
    if (value.length < (spec.minLength ?? 0)) errors.push(`${path} is shorter than minLength`);
    if (spec.maxLength !== undefined && value.length > spec.maxLength) errors.push(`${path} is longer than maxLength`);
    if (spec.pattern && !new RegExp(spec.pattern).test(value)) errors.push(`${path} does not match ${spec.pattern}`);
    if (spec.format === 'date-time' && (!/^\d{4}-\d\d-\d\dT/.test(value) || Number.isNaN(Date.parse(value)))) errors.push(`${path} must be a date-time`);
  }
  if (typeof value === 'number') {
    if (spec.minimum !== undefined && value < spec.minimum) errors.push(`${path} must be >= ${spec.minimum}`);
    if (spec.maximum !== undefined && value > spec.maximum) errors.push(`${path} must be <= ${spec.maximum}`);
  }
  if (Array.isArray(value)) {
    if (value.length < (spec.minItems ?? 0)) errors.push(`${path} has too few items`);
    if (spec.items) value.forEach((item, i) => errors.push(...check(item, spec.items, root, `${path}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of spec.required ?? []) if (!Object.hasOwn(value, key)) errors.push(`${path}.${key} is required`);
    for (const [key, item] of Object.entries(value)) {
      if (spec.properties?.[key]) errors.push(...check(item, spec.properties[key], root, `${path}.${key}`));
      else if (spec.additionalProperties === false) errors.push(`${path}.${key} is not allowed`);
      else if (spec.additionalProperties && typeof spec.additionalProperties === 'object') errors.push(...check(item, spec.additionalProperties, root, `${path}.${key}`));
    }
  }
  return errors;
}

const runtimeKinds = new Set(['runRecord', 'checkpointRecord', 'actionJournalRecord', 'runtimeGoalRecord', 'runtimeRunRecord', 'specialistTaskRecord', 'runtimeDecisionRecord', 'runtimeApprovalRecord', 'outboxActionRecord', 'runtimeFailureRecord', 'runtimeLeaseRecord']);

export function validateRecord(kind, record) {
  const root = runtimeKinds.has(kind) ? runtime : canonical;
  const spec = root.$defs?.[kind];
  if (!spec) throw new TypeError(`Unknown record schema: ${kind}`);
  const errors = check(record, spec, root, kind);
  const exclusiveInputs = {
    eventRecord: ['payload_ref', 'payload'],
    taskRecord: ['input_ref', 'payload'],
  }[kind];
  if (exclusiveInputs && record && typeof record === 'object') {
    const supplied = exclusiveInputs.filter(key => Object.hasOwn(record, key));
    if (supplied.length !== 1) errors.push(`${kind} must provide exactly one of ${exclusiveInputs.join(' and ')}`);
  }
  if (errors.length) throw new TypeError(`Invalid ${kind}: ${errors.join('; ')}`);
  return record;
}

export function recordSchema(kind) {
  const root = runtimeKinds.has(kind) ? runtime : canonical;
  if (!root.$defs?.[kind]) throw new TypeError(`Unknown record schema: ${kind}`);
  return structuredClone(root.$defs[kind]);
}
