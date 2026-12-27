/*! © 2026 slashwhat. MIT License. */
// vlan-migration.js — Finds VLAN assignments that change under corrected macro rules.
// Compares validated raw plans before any live-tree reconstruction can change IDs.
import { validateConfig } from './config-validate.js';
import { Subnet } from './subnet.js';
import { computeVlan, normalizeVlanTemplate } from './vlan-macro.js';
import { computeLegacyVlan } from './vlan-macro-legacy.js';

// The frozen legacy evaluator reports failures only as prose. Map each known
// phrase to the machine code the current evaluator uses so the two can be
// compared; anything unrecognised was an out-of-range result.
const LEGACY_ERROR_CODES = [
  ['syntax', 'syntax'],
  ['Empty', 'empty'],
  ['section ID', 'missing-id'],
  ['octets', 'ipv4-only'],
];

// Derive a machine code for a result that carries none of its own.
function inferCode(result) {
  if (result.warning) return 'reserved';
  if (result.valid) return '';
  const known = LEGACY_ERROR_CODES.find(([phrase]) => result.error.includes(phrase));
  return known ? known[1] : 'range';
}

// Reduce a result to whether it is usable, usable with a warning, or an error.
function vlanStatus(result) {
  if (!result.valid) return 'error';
  return result.warning ? 'warning' : 'valid';
}

// Compare semantic outcomes rather than presentation wording across app versions.
function canonicalVlan(result) {
  if (!result) return { value: null, status: 'unset', code: '' };
  return { value: result.value, status: vlanStatus(result), code: result.code || inferCode(result) };
}

// Raw child order matches getLeaves without constructing nodes or touching its ID counter.
function rawLeaves(tree) {
  const nodes = new Map(tree.nodes.map(node => [node.id, node]));
  const childIds = new Set(tree.nodes.flatMap(node => node.children || []));
  const pending = [tree.nodes.find(node => !childIds.has(node.id))];
  const leaves = [];
  while (pending.length) {
    const node = pending.pop();
    if (!node.children) leaves.push(node);
    else pending.push(nodes.get(node.children[1]), nodes.get(node.children[0]));
  }
  return leaves;
}

// Evaluate one section under both rule sets and report the rows that differ.
// The legacy side reads the template exactly as stored, because old files
// treated a whitespace-only override as set while the current rules inherit.
function sectionChanges(json, tree, sectionIndex) {
  const globalTemplate = json.vlanDisplay?.template;
  const legacyTemplate = tree.vlanTemplate || globalTemplate || '';
  const template = normalizeVlanTemplate(tree.vlanTemplate) || normalizeVlanTemplate(globalTemplate);
  const changes = [];
  rawLeaves(tree).forEach((node, index) => {
    const subnet = Subnet.parse(node.cidr);
    const legacy = legacyTemplate ? computeLegacyVlan(legacyTemplate, subnet, tree.sectionId, index) : null;
    const current = template ? computeVlan(template, subnet, tree.sectionId, index) : null;
    const old = canonicalVlan(legacy);
    const next = canonicalVlan(current);
    if (JSON.stringify(old) === JSON.stringify(next)) return;
    const fallbackReason = legacyTemplate.trim() ? 'operator positions' : 'empty override inherits global';
    changes.push({
      sectionIndex,
      sectionId: tree.sectionId || '',
      subnet: subnet.toString(),
      formula: template,
      legacyFormula: legacyTemplate,
      old,
      next,
      reason: next.code || fallbackReason,
    });
  });
  return changes;
}

// Every section is checked, even when the display hides VLAN or collapses its rows.
// Files already written under the current rules never need review.
export function analyzeVlanMigration(json) {
  const error = validateConfig(json);
  if (error) throw new Error(error);
  if (json.version === 3) return { required: false, changes: [] };
  const changes = json.trees.flatMap((tree, index) => sectionChanges(json, tree, index));
  return { required: changes.length > 0, changes };
}
