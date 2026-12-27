/*! © 2026 slashwhat. MIT License. */
// config.js — Serialize and deserialize slashwhat configurations.
// Pure logic, no DOM. Validation is delegated to config-validate.js.

import { Subnet } from './subnet.js';
import { setNextNodeId } from './splitter.js';
import { DEFAULT_COLOR_CONFIG } from './color-themes.js';
import { normalizeVlanTemplate } from './vlan-macro.js';
import { MAX_CONFIG_NODES } from './config-limits.js';
import { APP_ID, KNOWN_COLS } from './config-validate.js';
import {
  sanitizeRangeDisplay, sanitizeNumberDisplay, sanitizeNotesDisplay,
  sanitizeColorConfig, sanitizeNameDisplay, sanitizeVlanDisplay,
} from './config-sanitize.js';

const CURRENT_VERSION = 3;

// Accepted text must survive file and history restoration exactly. Resource
// limits apply to the whole config before import, never by silently cutting text.
function textValue(val) {
  if (typeof val !== 'string') return '';
  return val;
}


// --- Internal helpers ---

// Walk a single tree breadth-first and flatten every node into a plain
// object. Each node stores its children as [id, id] or null (leaf).
function flattenTree(tree) {
  const nodes = [];
  const queue = [tree];

  while (queue.length > 0) {
    const node = queue.shift();
    nodes.push({
      id: node.id,
      cidr: node.subnet.toString(),
      label: node.label ?? '',
      separator: node.separator ?? '-',
      description: node.description ?? '',
      notes: node.notes ?? '',
      // An empty string means "no color" in memory but is rejected by the
      // validator, so normalize it or a saved file could fail to reload.
      color: node.color || null,
      children: node.children
        ? [node.children[0].id, node.children[1].id]
        : null,
    });
    if (node.children) {
      queue.push(node.children[0], node.children[1]);
    }
  }
  return nodes;
}

// Rebuild a live tree from a flat node array. Creates Subnet objects,
// links parent/child pointers, and restores labels and separators.
function rebuildTree(nodes) {
  const nodeMap = new Map();

  // First pass: create all nodes with subnets but no links yet.
  for (const n of nodes) {
    nodeMap.set(n.id, {
      id: n.id,
      subnet: Subnet.parse(n.cidr),
      label: textValue(n.label),
      // A malformed separator falls back to the default rather than to ''
      // so hierarchical name segments never fuse together.
      separator: typeof n.separator === 'string' ? n.separator : '-',
      description: textValue(n.description),
      notes: textValue(n.notes),
      color: n.color ?? null,
      children: null,
      parent: null,
    });
  }

  // Second pass: wire up children and parent pointers.
  for (const n of nodes) {
    if (n.children) {
      const parent = nodeMap.get(n.id);
      const left = nodeMap.get(n.children[0]);
      const right = nodeMap.get(n.children[1]);
      parent.children = [left, right];
      left.parent = parent;
      right.parent = parent;
    }
  }

  // Find the root (the node with no parent after linking).
  let tree = null;
  for (const node of nodeMap.values()) {
    if (node.parent === null) { tree = node; break; }
  }
  return tree;
}

// Imported internal IDs can sit at JavaScript's integer boundary. Renumber only
// those exceptional files so subsequent adds/splits retain unique safe IDs.
function prepareEditableIds(entries) {
  const nodes = entries.map(entry => entry.tree);
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].children) nodes.push(...nodes[i].children);
  }
  const ceiling = Number.MAX_SAFE_INTEGER - MAX_CONFIG_NODES;
  if (entries.some(entry => entry.id >= ceiling)) entries.forEach((entry, index) => { entry.id = index; });
  if (nodes.some(node => node.id >= ceiling)) nodes.forEach((node, index) => { node.id = index; });
  setNextNodeId(nodes.reduce((max, node) => Math.max(max, node.id), 0) + 1);
}

// --- Serialization ---

// Serialize the full forest state into the v3 JSON format. Each tree
// becomes an entry in the "trees" array with its metadata.
export function serializeForest(entries, colOrder, visibleCols, ds) {
  const { rangeDisplay, numberDisplay, notesDisplay, colorConfig, nameDisplay, vlanDisplay } = ds;
  const trees = entries.map(entry => ({
    forestId: entry.id,
    rootCIDR: entry.tree.subnet.toString(),
    collapsed: entry.collapsed,
    description: entry.description ?? '',
    notes: entry.notes ?? '',
    name: entry.name ?? '',
    sectionId: entry.sectionId ?? '',
    vlanTemplate: normalizeVlanTemplate(entry.vlanTemplate),
    nodes: flattenTree(entry.tree),
  }));

  return {
    app: APP_ID,
    description: 'Subnet configuration exported from slashwhat.net',
    version: CURRENT_VERSION,
    vlanMacroVersion: 2,
    exportedAt: new Date().toISOString(),
    trees,
    colOrder: [...colOrder],
    visibleCols: [...visibleCols],
    rangeDisplay,
    numberDisplay,
    notesDisplay: notesDisplay ?? { lines: '1', fontSize: 'normal' },
    colorConfig: colorConfig ?? { ...DEFAULT_COLOR_CONFIG },
    nameDisplay: nameDisplay ?? { mode: 'manual' },
    vlanDisplay: { template: normalizeVlanTemplate(vlanDisplay?.template), presetName: vlanDisplay?.presetName ?? '' },
    layout: ds.layout,
  };
}

// --- Deserialization ---

// Only keep columns that still exist so configs with unknown column keys
// don't cause rendering errors; a missing list means "use the defaults".
function knownColumns(keys) {
  return Array.isArray(keys) ? keys.filter(key => KNOWN_COLS.has(key)) : null;
}

// Legacy files omitted section IDs; allocate around explicit IDs to preserve
// distinct edit/delete targets without changing any existing section identity.
function forestIdAllocator(trees) {
  const usedIds = new Set(trees.map(tree => tree.forestId));
  let nextId = 0;
  return tree => {
    if (tree.forestId !== undefined) return tree.forestId;
    while (usedIds.has(nextId)) nextId++;
    usedIds.add(nextId);
    return nextId++;
  };
}

// Deserialize a validated config into forest entries plus display settings.
export function deserializeConfig(json) {
  const forestId = forestIdAllocator(json.trees);
  const entries = json.trees.map(t => ({
    id: forestId(t),
    tree: rebuildTree(t.nodes),
    // Only a literal true collapses: a truthy string such as "no" would
    // otherwise hide the section and be written back out unchanged.
    collapsed: t.collapsed === true,
    description: textValue(t.description),
    notes: textValue(t.notes),
    name: textValue(t.name),
    sectionId: textValue(t.sectionId),
    vlanTemplate: normalizeVlanTemplate(t.vlanTemplate),
  }));

  prepareEditableIds(entries);

  return {
    entries,
    colOrder: knownColumns(json.colOrder),
    visibleCols: knownColumns(json.visibleCols),
    rangeDisplay: sanitizeRangeDisplay(json.rangeDisplay),
    numberDisplay: sanitizeNumberDisplay(json.numberDisplay),
    notesDisplay: sanitizeNotesDisplay(json.notesDisplay),
    colorConfig: sanitizeColorConfig(json.colorConfig),
    nameDisplay: sanitizeNameDisplay(json.nameDisplay),
    vlanDisplay: sanitizeVlanDisplay(json.vlanDisplay),
    layout: json.layout,
  };
}
