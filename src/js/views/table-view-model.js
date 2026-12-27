/*! © 2026 slashwhat. MIT License. */
// table-view-model.js — DOM-free derived state for splitter table rendering.

import { getLeaves } from '../core/splitter.js';
import { buildOverlapIndex } from '../core/forest.js';
import { assignRowColors } from '../core/color-assign.js';
import { computeVlan, normalizeVlanTemplate } from '../core/vlan-macro.js';
import { computeJoinBars } from './join-render.js';

const DEFAULT_HELPERS = {
  getLeaves,
  buildOverlapIndex,
  assignRowColors,
  computeVlan,
  computeJoinBars,
};

// Compute per-leaf VLAN results once without storing display-only data on the
// domain tree, which keeps exports and alternate renderers deterministic.
export function computeTreeVlanValues(entry, leaves, vlanDisplay, visible, calculate = computeVlan) {
  if (!visible) return leaves.map(() => null);
  const template = normalizeVlanTemplate(entry.vlanTemplate) || normalizeVlanTemplate(vlanDisplay?.template);
  if (!template) return leaves.map(() => null);
  return leaves.map((leaf, index) => calculate(template, leaf.subnet, entry.sectionId, index));
}

// Build join-cell placement after global depth is known so every tree aligns
// without repeating tree traversal inside the HTML renderer.
function buildJoinLayout(treeModel, globalMaxDepth) {
  const joinGrid = treeModel.leaves.map(() => new Array(globalMaxDepth).fill(null));
  const consumed = treeModel.leaves.map(() => new Array(globalMaxDepth).fill(false));
  const depthOffset = (globalMaxDepth - 1) - treeModel.maxDepth;

  for (const bar of treeModel.bars) {
    const adjustedDepth = bar.depth + depthOffset;
    joinGrid[bar.startRow][adjustedDepth] = bar;
    for (let row = bar.startRow + 1; row < bar.startRow + bar.spanRows; row++) {
      consumed[row][adjustedDepth] = true;
    }
  }
  return { joinGrid, consumed };
}

// Keep the cache local to a renderer. Snapshot IDs and immutable subnets because
// edits mutate entries in place and a loaded plan can reuse earlier IDs.
function rootWarnings(entries, previous, compute) {
  const cached = previous?.roots;
  if (cached?.length === entries.length && entries.every((entry, i) =>
    cached[i].entry === entry && cached[i].id === entry.id && cached[i].subnet === entry.tree.subnet)) {
    return previous;
  }
  return {
    roots: entries.map(entry => ({ entry, id: entry.id, subnet: entry.tree.subnet })),
    ...compute(entries),
  };
}

// Derive all expensive table display data once so full and scoped renderers
// consume the same tested model and cannot drift in their calculations.
export function buildTableViewModel(entries, ds, visibleCols, isDarkTheme, options = {}) {
  const helpers = { ...DEFAULT_HELPERS, ...options };
  const trees = [];
  let maxBarDepth = 0;

  for (const entry of entries) {
    if (entry.collapsed) {
      trees.push({ entry, leaves: [], bars: [], maxDepth: 0, rowColors: [], vlanValues: [] });
      continue;
    }
    const leaves = helpers.getLeaves(entry.tree);
    const { bars, maxDepth } = helpers.computeJoinBars(entry.tree, leaves);
    const rowColors = helpers.assignRowColors(leaves, bars, ds.colorConfig, isDarkTheme);
    const vlanValues = computeTreeVlanValues(
      entry, leaves, ds.vlanDisplay, visibleCols.has('vlan'), helpers.computeVlan
    );
    trees.push({ entry, leaves, bars, maxDepth, rowColors, vlanValues });
    if (maxDepth > maxBarDepth) maxBarDepth = maxDepth;
  }

  const globalMaxDepth = maxBarDepth + 1;
  for (const tree of trees) Object.assign(tree, buildJoinLayout(tree, globalMaxDepth));

  const warnings = ds.showWarnings
    ? {
        ...rootWarnings(entries, options.previousWarnings, helpers.buildOverlapIndex),
        showTooltips: ds.showTooltips,
      }
    : null;

  return {
    globalMaxDepth,
    warnings,
    trees,
    treeById: new Map(trees.map(tree => [tree.entry.id, tree])),
  };
}
