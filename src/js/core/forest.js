/*! © 2026 slashwhat. MIT License. */
// forest.js — Ordered collection of independent subnet trees.
// Pure logic, no DOM. The forest model allows users to work with multiple
// subnets simultaneously. Each entry wraps a tree root with metadata
// (id, collapsed state). The view layer iterates entries to render
// per-tree sections in a single table.

import { buildTreeKeepingIds, findNodeById, getNextNodeId, setNextNodeId } from './splitter.js';
import { initNodeName } from './naming.js';

// Unique ID for each tree entry, used as DOM data-attribute. Never reused after deletion to avoid stale references.
let _forestId = 0;

// The ordered list of tree entries. New trees prepend (appear at top,
// directly below the input row).
let _entries = [];

// Detect whether a new subnet overlaps any existing tree root in the forest.
// Returns overlap info so the caller can warn the user without blocking the add.
export function checkOverlap(subnet, entries) {
  const conflicts = [];
  for (const entry of entries) {
    const root = entry.tree.subnet;
    if (root.isIPv4 !== subnet.isIPv4) continue;

    if (subnet.containsSubnet(root)) {
      conflicts.push({ entry, relationship: 'contains' });
    } else if (root.containsSubnet(subnet)) {
      conflicts.push({ entry, relationship: 'contained-by' });
    } else if (root.overlaps(subnet)) {
      conflicts.push({ entry, relationship: 'overlaps' });
    }
  }
  return { overlaps: conflicts.length > 0, conflicts };
}

// Add a new subnet tree to the forest. Prepends so it appears directly
// below the input row, pushing existing trees down. Returns the new entry
// plus overlap info so the view can warn about conflicting address space.
export function addTree(subnet) {
  const overlapInfo = checkOverlap(subnet, _entries);
  const tree = buildTreeKeepingIds(subnet);
  initNodeName(tree);
  const entry = { id: _forestId++, tree, collapsed: false, description: '', notes: '', name: '', sectionId: '' };
  _entries.unshift(entry);
  return { entry, ...overlapInfo };
}

// Remove a tree by its forest entry ID. Used when the user clicks the
// delete button on a tree header row.
export function removeTree(forestId) {
  _entries = _entries.filter(e => e.id !== forestId);
}

// Swap a tree with its neighbor to reorder. Direction is -1 (move up,
// toward the input row) or +1 (move down, away from input row).
// No-op at boundaries or for invalid offsets, which would corrupt array membership.
export function moveTree(forestId, direction) {
  if (direction !== -1 && direction !== 1) return;
  const idx = _entries.findIndex(e => e.id === forestId);
  if (idx === -1) return;
  const targetIdx = idx + direction;
  if (targetIdx < 0 || targetIdx >= _entries.length) return;
  [_entries[idx], _entries[targetIdx]] = [_entries[targetIdx], _entries[idx]];
}

// Toggle the collapsed state of a tree. Collapsed trees only show their
// header row; their data rows are hidden.
export function toggleCollapse(forestId) {
  const entry = _entries.find(e => e.id === forestId);
  if (entry) entry.collapsed = !entry.collapsed;
}

// Return the full ordered entries array. The view iterates this to
// render tree sections in order.
export function getEntries() {
  return [..._entries];
}

// Search all trees for a node by its globally unique ID. Needed because
// DOM events only carry a node ID and we need to find which tree it
// belongs to for split/merge/name operations.
export function findNodeAcrossForest(nodeId) {
  for (const entry of _entries) {
    const found = findNodeById(entry.tree, nodeId);
    if (found) return found;
  }
  return null;
}

// Sort wider CIDRs first at equal starts so every containing block precedes
// its descendants. Keep IPv6 endpoints exact and separate from IPv4.
function compareRanges(a, b) {
  if (a.v4 !== b.v4) return a.v4 ? -1 : 1;
  if (a.start !== b.start) return a.start < b.start ? -1 : 1;
  return a.prefix - b.prefix;
}

// CIDRs are nested or disjoint. In sorted order all descendants are contiguous
// and each parent link points to another containing range, including duplicates.
// Defer listing matches so thousands of identical roots still need linear space.
function relatedEntries(ranges, index) {
  const current = ranges[index];
  const matches = ranges.slice(index + 1, current.limit);
  for (let parent = current.parent; parent; parent = parent.parent) matches.push(parent);
  return matches.sort((a, b) => a.order - b.order).map(match => match.entry);
}

// Each range enters and leaves the active stack once after the O(n log n) sort.
// Store positions so header tooltips visit just the matching sections.
export function buildOverlapIndex(entries) {
  const ranges = entries.map((entry, order) => {
    const subnet = entry.tree.subnet;
    const v4 = subnet.isIPv4;
    const start = v4 ? subnet.network.toNumber() : subnet.network.toBigInt();
    const end = v4 ? subnet.broadcast.toNumber() : subnet.broadcast.toBigInt();
    return { entry, order, v4, start, end, prefix: subnet.prefix, limit: entries.length };
  }).sort(compareRanges);
  const overlappingIds = new Set();
  const positions = new Map();
  let active = null;
  for (const [index, range] of ranges.entries()) {
    while (active && (active.v4 !== range.v4 || active.end < range.start)) {
      active.limit = index;
      active = active.parent;
    }
    range.parent = active;
    if (active) {
      overlappingIds.add(active.entry.id);
      overlappingIds.add(range.entry.id);
    }
    positions.set(range.entry.id, index);
    active = range;
  }
  return {
    overlappingIds,
    relatedEntries: id => relatedEntries(ranges, positions.get(id)),
  };
}

// Keep the Set-only API for callers that only need to flag overlapping roots.
export function computeAllOverlaps(entries) {
  return buildOverlapIndex(entries).overlappingIds;
}

// Remove all entries and reset the ID counter. Used when the user
// loads a new config or wants a clean slate.
export function clearForest() {
  _entries = [];
  _forestId = 0;
}

// Copy the membership list so later caller edits cannot silently remove trees.
// Used by deserialization; also advances the forestId counter past
// existing IDs to avoid collisions with future addTree() calls.
export function replaceForest(entries) {
  _entries = [...entries];
  const maxId = entries.reduce((m, e) => Math.max(m, e.id), -1);
  _forestId = maxId + 1;
}

// Removed nodes leave gaps that the serialized plan cannot reconstruct on rollback.
export function captureForestIds() {
  const forestId = _forestId;
  const nodeId = getNextNodeId();
  return () => {
    _forestId = forestId;
    setNextNodeId(nodeId);
  };
}

// Run synchronous domain operations on isolated metadata and topology. Only
// immutable address values are shared. Never call UI or client code in work.
export function stageForest(work) {
  const live = _entries;
  const restoreIds = captureForestIds();
  const originals = new Map();
  // Retain a reverse lookup so unchanged UI references survive a commit.
  function copy(item) {
    const draft = { ...item };
    originals.set(draft, item);
    return draft;
  }
  // Rewire both directions so name traversal cannot cross into live nodes.
  function clone(node, parent) {
    const draft = copy(node);
    draft.parent = parent;
    draft.children = node.children?.map(child => clone(child, draft)) ?? null;
    return draft;
  }
  // Preserve identity for observers and the root overlap cache on publication.
  function publishNode(node, parent) {
    const target = originals.get(node) || node;
    Object.assign(target, node, { parent });
    target.children = node.children?.map(child => publishNode(child, target)) ?? null;
    return target;
  }
  try {
    _entries = live.map(entry => Object.assign(copy(entry), { tree: clone(entry.tree, null) }));
    const result = work();
    const entries = _entries;
    const useDraftIds = captureForestIds();
    return { result, publish() {
      _entries = entries.map(entry => Object.assign(originals.get(entry) || entry, entry,
        { tree: publishNode(entry.tree, null) }));
      useDraftIds();
    } };
  } finally {
    _entries = live;
    restoreIds();
  }
}
