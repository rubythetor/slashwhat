/*! © 2026 slashwhat. MIT License. */
// Planner mutations take data only, so the same operations work without a DOM.
import { addTree, removeTree, moveTree, toggleCollapse, getEntries } from '../core/forest.js';
import { splitNode, mergeNodes, getNextNodeId, setNextNodeId, findNodeById } from '../core/splitter.js';
import { prepareSplitTo } from '../core/split-to.js';
import { displayFields, displayValue, setDisplay } from './display.js';
import { Subnet } from '../core/subnet.js';
import { getNamePath, initChildNames, convertManualToAutomatic, convertAutomaticToManual, clearAllNames } from '../core/naming.js';
import { validateVlanTemplate, normalizeVlanTemplate } from '../core/vlan-macro.js';

export const actions = {
  add: 'cidr name? sectionId?',
  split: 'nodeId prefix?',
  join: 'nodeId label? description? notes?',
  setName: 'nodeId name',
  editNode: 'nodeId label? separator? description? notes? color?',
  editSection: 'forestId name? sectionId? description? notes? vlanTemplate?',
  setVlan: 'forestId template',
  setGlobalVlan: 'template presetName? clearOverrides?',
  setNaming: 'mode conversion?',
  setDisplay: displayFields,
  move: 'forestId direction',
  toggleCollapse: 'forestId',
  remove: 'forestId',
};

// Optional IDs feed VLAN arithmetic, so both editors must accept the same decimal strings.
export function validateSectionId(value) {
  return /\D/.test(value) ? 'Use digits only for the section ID or leave it blank.' : '';
}

// Keep command discovery and accepted fields together. Copy primitives before
// entering the draft so getters and coercion cannot run inside a transaction.
export function readCommand(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Expected a command object');
  const cmd = { ...input };
  if (typeof cmd.action !== 'string' || !Object.hasOwn(actions, cmd.action)) throw Error('Unknown action');
  const fields = actions[cmd.action].split(' ');
  for (const field of fields) {
    if (!field.endsWith('?') && !Object.hasOwn(cmd, field)) throw Error('Missing ' + field);
  }
  const known = fields.map(field => field.replace(/\?$/, ''));
  for (const key of Object.keys(cmd)) {
    if (key !== 'action' && !known.includes(key)) throw Object.assign(Error('Unknown field ' + key), { path: key });
  }
  for (const [key, value] of Object.entries(cmd)) {
    if (key === 'action') continue;
    if (cmd.action === 'setDisplay') cmd[key] = displayValue(key, value);
    else if (['nodeId', 'forestId', 'prefix', 'direction'].includes(key)) {
      if (!Number.isSafeInteger(value)) throw Error('Expected integer ' + key);
    } else if (key === 'clearOverrides') {
      if (typeof value !== 'boolean') throw Error('Expected boolean clearOverrides');
    } else if (key === 'color') {
      if (value !== null && (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value))) throw Error('Invalid color');
    } else if (typeof value !== 'string') throw Error('Expected string ' + key);
  }
  const error = validateSectionId(cmd.sectionId ?? '');
  if (error) throw Error(error);
  return cmd;
}

// The same grammar applies to section overrides and inherited templates.
function vlan(template) {
  const error = validateVlanTemplate(template);
  if (error) throw Error(error);
  return normalizeVlanTemplate(template);
}

// A blank override restores inheritance without modifying the global template.
export function editSection(entry, patch) {
  for (const key of ['name', 'sectionId', 'description', 'notes']) {
    if (Object.hasOwn(patch, key)) entry[key] = patch[key];
  }
  if ('vlanTemplate' in patch) entry.vlanTemplate = vlan(patch.vlanTemplate);
}

// Dialog choices and direct calls must agree about which metadata needs a decision.
export function joinChoices(node) {
  if (!node.children) throw Error('Choose the parent of two leaves');
  const [left, right] = node.children;
  const names = [node, left, right].map((item, index) => ({ index, value: item.label })).filter(item => item.value);
  const conflicts = [];
  if (new Set(names.map(item => item.value)).size > 1) conflicts.push('label');
  for (const key of ['description', 'notes']) {
    if ((left[key] ?? '') !== (right[key] ?? '')) conflicts.push(key);
  }
  return { names, conflicts };
}

// A join must explicitly resolve each differing authored field before discarding leaves.
export function joinNode(node, cmd) {
  const { names, conflicts } = joinChoices(node);
  const [left, right] = node.children;
  const missing = conflicts.filter(key => cmd[key] === undefined);
  if (missing.length) throw Object.assign(Error('Resolve ' + missing.join(', ')), { code: 'CONFLICT' });
  mergeNodes(left, right);
  node.label = cmd.label ?? names[0]?.value ?? '';
  node.notes = cmd.notes ?? left.notes ?? '';
  node.description = cmd.description ?? left.description ?? '';
  node.color = left.color || null;
}

// Preserve ordinary IPv6 and /31 splits alongside the bounded IPv4 Split To operation.
function divide(node, prefix, plan) {
  const automatic = plan.nameDisplay.mode === 'automatic';
  if (prefix !== undefined) {
    const candidate = prepareSplitTo(node, prefix, plan, getNextNodeId(), automatic);
    node.children = candidate.root.children;
    node.children.forEach(child => { child.parent = node; });
    setNextNodeId(candidate.nextId);
    return candidate.firstChildId;
  }
  splitNode(node);
  initChildNames(node, automatic);
  if (node.color) node.children.forEach(child => { child.color = node.color; });
  return node.children[0].id;
}

// Conversion choices affect existing labels throughout the forest.
function naming(cmd, plan) {
  if (!['automatic', 'manual'].includes(cmd.mode)) throw Error('Invalid naming mode');
  if (cmd.conversion !== undefined && (!['convert', 'clear'].includes(cmd.conversion)
    || cmd.mode !== 'automatic')) throw Error('Invalid conversion');
  if (cmd.mode === plan.nameDisplay.mode) return;
  if (cmd.mode === 'manual') convertAutomaticToManual(getEntries());
  else if (cmd.conversion === 'clear') clearAllNames(getEntries());
  else convertManualToAutomatic(getEntries());
  plan.nameDisplay = { mode: cmd.mode };
}

// Planner exposes ancestors only as nonempty automatic name segments.
// A separator belongs to the segment following a named ancestor.
function validateRowEdit(node, cmd, automatic) {
  if (node.children) {
    if (['notes','description','color'].some(key => key in cmd)) {
      throw Error('Choose a leaf for notes, description or color');
    }
    if (!automatic || !node.label) throw Error('Choose a visible name segment');
  }
  if ('separator' in cmd && (!automatic || !getNamePath(node).slice(0,-1).some(part => part.label))) {
    throw Error('Choose a visible name separator');
  }
}

// Resolve IDs against the latest draft so a batch can target newly split leaves.
export function runCommand(cmd, plan) {
  if (cmd.action === 'add') {
    const { entry, conflicts } = addTree(Subnet.parse(cmd.cidr));
    editSection(entry, cmd);
    return { forestId: entry.id, nodeId: entry.tree.id, cidr: entry.tree.subnet.toString(),
      conflicts: conflicts.map(({ entry, relationship }) =>
        ({ forestId: entry.id, cidr: entry.tree.subnet.toString(), relationship })) };
  }
  if (cmd.action === 'setDisplay') return setDisplay(cmd,plan);
  if (cmd.action === 'setNaming') {
    naming(cmd, plan);
    return {};
  }
  if (cmd.action === 'setGlobalVlan') {
    plan.vlanDisplay = { template: vlan(cmd.template), presetName: cmd.presetName ?? '' };
    if (cmd.clearOverrides) getEntries().forEach(entry => { entry.vlanTemplate = ''; });
    return {};
  }
  if ('forestId' in cmd) {
    const entry = getEntries().find(e => e.id === cmd.forestId);
    if (!entry) throw Error('Unknown forestId');
    switch (cmd.action) {
      case 'editSection': editSection(entry, cmd); break;
      case 'setVlan': entry.vlanTemplate = vlan(cmd.template); break;
      case 'remove': removeTree(entry.id); break;
      case 'toggleCollapse': toggleCollapse(entry.id); break;
      case 'move':
        if (Math.abs(cmd.direction) !== 1) throw Error('Direction must be -1 or 1');
        moveTree(entry.id, cmd.direction);
    }
    return { forestId: entry.id };
  }
  let node;
  const owner = getEntries().find(e => (node = findNodeById(e.tree, cmd.nodeId)));
  if (!owner) throw Error('Unknown nodeId');
  if (cmd.action === 'editNode' || cmd.action === 'setName') {
    validateRowEdit(node, cmd, plan.nameDisplay.mode === 'automatic');
  }
  const result = { forestId: owner.id, nodeId: node.id };
  if (cmd.action === 'split') {
    result.firstChildId = divide(node, cmd.prefix, plan);
    result.children = node.children.map(child => ({ id: child.id, cidr: child.subnet.toString() }));
  } else if (cmd.action === 'join') joinNode(node, cmd);
  else if (cmd.action === 'setName') node.label = cmd.name.trim();
  else {
    if ('label' in cmd) node.label = cmd.label.trim();
    if ('separator' in cmd) node.separator = cmd.separator || '-';
    for (const key of ['notes', 'description', 'color']) if (key in cmd) node[key] = cmd[key];
  }
  return result;
}
