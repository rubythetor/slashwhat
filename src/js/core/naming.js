/*! © 2026 slashwhat. MIT License. */
// naming.js — Hierarchical subnet naming with inherited prefixes and separators.
// Pure data logic, no DOM or rendering.
//
// Each tree node has a label (user-editable name) and a separator (character
// between this label and its parent's label, default "-"). The full display
// name of a leaf is built by walking root→leaf and joining non-empty labels
// with their separators: e.g. "Servers" → "Servers-Web" → "Servers-Web-1".

import { getLeaves } from './splitter.js';

// Initialize naming properties on the root node when a new tree is created.
// Called once when the user enters a subnet and the tree is first built.
export function initNodeName(node) {
  node.label = '';
  node.separator = '-';
  node.description = '';
  node.notes = '';
}

// Assign default labels to newly split children and inherit the parent's
// separator. When autoLabel is true (automatic naming mode), children always
// get "1"/"2". When false (manual mode), children only get "1"/"2" if the
// parent already has a label — so splitting "Servers" still produces
// "Servers-1"/"Servers-2", but splitting an unnamed node stays blank.
// Guard: if parent has no children (called on a leaf by mistake), bail out.
export function initChildNames(parent, autoLabel = true) {
  if (!parent.children) return;
  const [a, b] = parent.children;
  const parentLabel = parent.label ?? '';
  if (autoLabel) {
    // Automatic (hierarchical) mode: always "1"/"2", joined via separators.
    a.label = '1';
    b.label = '2';
  } else if (parentLabel) {
    // Manual (flat) mode with a named parent: copy the full name with a
    // numeric suffix so "Chicken" becomes "Chicken 1" / "Chicken 2".
    a.label = `${parentLabel} 1`;
    b.label = `${parentLabel} 2`;
  } else {
    a.label = '';
    b.label = '';
  }
  a.separator = parent.separator ?? '-';
  b.separator = parent.separator ?? '-';
  a.description = parent.description ?? '';
  b.description = parent.description ?? '';
  a.notes = parent.notes ?? '';
  b.notes = parent.notes ?? '';
}

// Walk from a leaf up to the root and return the naming path.
// Each entry has { id, label, separator } — the view uses this to render
// clickable name segments. Returned in root-to-leaf order so the display
// reads naturally left to right. `labelOf` lets a conversion preview the
// path under labels it has planned but not yet written.
// The ?? fallbacks handle nodes that were created before naming was added
// (e.g. if the tree was built by an older version of splitter.js).
export function getNamePath(leaf, labelOf = node => node.label) {
  const path = [];
  let node = leaf;
  while (node) {
    path.push({ id: node.id, label: labelOf(node) ?? '', separator: node.separator ?? '-' });
    node = node.parent;
  }
  path.reverse();
  return path;
}

// Join a naming path into the text a row displays: blank segments vanish
// and each remaining segment is introduced by its own separator.
function joinPath(path) {
  return path
    .filter(segment => segment.label !== '')
    .map((segment, index) => (index === 0 ? segment.label : segment.separator + segment.label))
    .join('');
}

// Walk all nodes in a tree (pre-order). Used by conversion functions
// that need to visit every node, not just leaves.
function walkAll(node, fn) {
  if (!node) return;
  fn(node);
  if (node.children) {
    walkAll(node.children[0], fn);
    walkAll(node.children[1], fn);
  }
}

// Longest run of leading characters every label has in common; the raw
// material a shared ancestor name is cut from.
function commonPrefix(labels) {
  let common = labels[0] ?? '';
  for (const label of labels) {
    let i = 0;
    while (i < common.length && common[i] === label[i]) i++;
    common = common.slice(0, i);
  }
  return common;
}

// A prefix belongs to the parent only if every leaf either is that prefix or
// continues with its own branch's separator. Requiring the separator keeps
// "Web10"/"Web11" intact; an empty separator would match any shared letters.
function fitsPrefix(prefix, groups, labels) {
  return groups.every(({ sep, leaves }) => sep !== '' && leaves.every(leaf => {
    const label = labels.get(leaf);
    return label === prefix || label.startsWith(prefix + sep);
  }));
}

// Find the longest name the leaves under a node can give up to it, so
// "DC1-Web"/"DC1-DB" hand "DC1" back to their common ancestor. A prefix that
// is the whole of every label is skipped: it would leave each leaf nameless.
function sharedPrefix(node, labels) {
  const groups = node.children.map(child => ({
    sep: child.separator ?? '-',
    leaves: getLeaves(child),
  }));
  const all = groups.flatMap(group => group.leaves.map(leaf => labels.get(leaf)));
  const common = commonPrefix(all);
  for (let length = common.length; length > 0; length--) {
    const prefix = common.slice(0, length);
    if (all.every(label => label === prefix)) continue;
    if (fitsPrefix(prefix, groups, labels)) return prefix;
  }
  return '';
}

// Flattening to manual mode bakes the whole path into every leaf and blanks
// the ancestors. Lift each shared prefix back onto the unnamed ancestor it
// came from, so converting back restores the hierarchy instead of leaving
// every name flat. `labels` is the working label of every node; `recovered`
// collects the ancestors that received a prefix.
function liftSharedPrefixes(node, labels, recovered) {
  if (node.children === null) return;
  const prefix = labels.get(node) ? '' : sharedPrefix(node, labels);
  if (prefix) {
    labels.set(node, prefix);
    recovered.add(node);
    for (const child of node.children) stripPrefix(child, prefix, labels);
  }
  liftSharedPrefixes(node.children[0], labels, recovered);
  liftSharedPrefixes(node.children[1], labels, recovered);
}

// Remove a lifted prefix and the branch separator that joined it from every
// leaf below, so the text is not shown twice once the ancestor carries it.
function stripPrefix(child, prefix, labels) {
  const cut = prefix.length + (child.separator ?? '-').length;
  for (const leaf of getLeaves(child)) labels.set(leaf, labels.get(leaf).slice(cut));
}

// Manual mode names fresh children "{parent} 1"/"{parent} 2". Those are
// defaults, not user choices, so they may collapse to a positional segment —
// but only under a parent the user named, never under a recovered prefix,
// where the same text is part of a name being restored.
function isDefaultName(leaf, { labels, recovered }) {
  const parent = leaf.parent;
  if (!parent || recovered.has(parent)) return false;
  const parentLabel = labels.get(parent);
  const own = labels.get(leaf);
  return Boolean(parentLabel) && (own === `${parentLabel} 1` || own === `${parentLabel} 2`);
}

// Decide the automatic-mode label for one non-root node. Named leaves keep
// their text and unnamed ones become positional. An unnamed ancestor of a
// named leaf stays blank, because a positional segment there would change
// what that leaf displays; every other ancestor becomes positional.
function automaticLabel(node, plan) {
  const { original, labels, recovered, named } = plan;
  const position = node === node.parent.children[0] ? '1' : '2';
  if (node.children === null) return named.has(node) ? labels.get(node) : position;
  if (recovered.has(node)) return labels.get(node);
  const shieldsNamedLeaf = original.get(node) === '' && getLeaves(node).some(leaf => named.has(leaf));
  return shieldsNamedLeaf ? '' : position;
}

// Work out every node's automatic-mode label for one tree without touching
// it, so the result can be checked before anything is written. A section
// name only fills an unnamed root when no leaf is named: otherwise it would
// be stacked in front of names the user already sees.
function planAutomaticLabels(entry, lift) {
  const root = entry.tree;
  const original = new Map();
  walkAll(root, node => original.set(node, node.label ?? ''));
  const labels = new Map(original);
  const recovered = new Set();
  if (lift) liftSharedPrefixes(root, labels, recovered);

  const plan = { original, labels, recovered, named: new Set(), final: new Map() };
  for (const leaf of getLeaves(root)) {
    if (original.get(leaf) !== '' && !isDefaultName(leaf, plan)) plan.named.add(leaf);
  }
  const sectionName = plan.named.size === 0 ? (entry.name ?? '') : '';
  plan.final.set(root, labels.get(root) || sectionName);
  walkAll(root, node => {
    if (node.parent) plan.final.set(node, automaticLabel(node, plan));
  });
  return plan;
}

// A named leaf whose ancestors were all blank showed exactly its own label
// in manual mode, and must show the same text afterwards. Leaves under an
// ancestor the user named are exempt: that name is meant to be prepended.
function displaysPreserved(plan) {
  const { original, final, named } = plan;
  for (const leaf of named) {
    const path = getNamePath(leaf, node => final.get(node));
    const hadNamedAncestor = getNamePath(leaf, node => original.get(node))
      .slice(0, -1).some(segment => segment.label !== '');
    if (!hadNamedAncestor && joinPath(path) !== original.get(leaf)) return false;
  }
  return true;
}

// Convert manual flat labels to automatic hierarchical segments.
// Recovers any hierarchy that an earlier automatic→manual conversion baked
// into the leaf names, names unnamed leaves positionally ("1"/"2"), and
// never changes the text a named leaf displays. Recovery is a best effort:
// if lifting prefixes would alter a displayed name (mixed separators can do
// this), the tree keeps its flat names instead.
// Returns count of labels converted (for toast feedback).
export function convertManualToAutomatic(entries) {
  let converted = 0;
  // Write a label only when it differs so the count reflects real changes.
  const assign = (node, label) => {
    if ((node.label ?? '') === label) return;
    node.label = label;
    converted++;
  };
  for (const entry of entries) {
    let plan = planAutomaticLabels(entry, true);
    if (!displaysPreserved(plan)) plan = planAutomaticLabels(entry, false);
    walkAll(entry.tree, node => assign(node, plan.final.get(node)));
  }
  return converted;
}

// Flatten automatic hierarchical names into manual flat labels.
// For each leaf, computes the full root→leaf display name (e.g. "Servers-Web-1")
// and stores it directly as the leaf's label so it renders correctly in manual
// mode. Non-leaf labels are cleared (invisible in manual mode, avoids stale
// data if the user switches back later). Returns count of converted labels.
export function convertAutomaticToManual(entries) {
  let converted = 0;
  const auto = { mode: 'automatic' };
  for (const entry of entries) {
    // Bake full path into each leaf's label
    walkAll(entry.tree, node => {
      if (node.children !== null) return;
      const display = buildDisplayName(node, auto);
      if (display !== (node.label ?? '')) {
        node.label = display;
        converted++;
      }
    });
    // Clear non-leaf labels (invisible in manual mode, avoids stale data)
    walkAll(entry.tree, node => {
      if (node.children !== null && (node.label ?? '') !== '') {
        node.label = '';
      }
    });
  }
  return converted;
}

// Clear every label in every tree. Used when the user wants a fresh start
// after switching to automatic naming mode.
export function clearAllNames(entries) {
  for (const entry of entries) {
    walkAll(entry.tree, node => { node.label = ''; });
  }
}

// Build the plain-text display name for a leaf, respecting the naming mode.
// In manual mode only the leaf's own label is returned. In automatic mode
// the full root→leaf path is joined with separators (e.g. "Servers-Web-1").
// This is the single source of truth for name→string conversion — CSV export,
// config serialization, and any future consumer should call this rather than
// reimplementing the path-joining logic.
export function buildDisplayName(leaf, nameDisplay) {
  const isManual = !nameDisplay || nameDisplay.mode !== 'automatic';
  if (isManual) return leaf.label ?? '';

  return joinPath(getNamePath(leaf));
}
