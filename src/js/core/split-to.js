/*! © 2026 slashwhat. MIT License. */
// Detached candidates make large splits previewable without spending live IDs.
import { splitNodeWithFactory } from './splitter.js';
import { initChildNames } from './naming.js';
import { serializeForest } from './config.js';
import { MAX_CONFIG_BYTES, MAX_CONFIG_NODES, configCapacityError } from './config-limits.js';
import { Subnet } from './subnet.js';

// Batch choices stop at /30 while ordinary binary splitting keeps its boundaries.
export function canSplitTo(node) {
  return Boolean(node && node.children === null && node.subnet.isIPv4 && node.subnet.prefix < 30);
}

// Arithmetic counts stay exact even for /0, before any candidate allocation.
export function splitToCounts(node, target) {
  if (!canSplitTo(node)) throw new RangeError('Split To requires an eligible IPv4 leaf');
  if (!Number.isInteger(target) || target <= node.subnet.prefix || target > 30) {
    throw new RangeError('Invalid Split To target prefix');
  }
  const leaves = 2 ** (target - node.subnet.prefix);
  return { leaves, extraNodes: 2 * (leaves - 1) };
}

// Matching an ID alone can select an already-split or replaced subnet from a stale plan.
function splitPlanOwner(plan, root) {
  const owner = plan.trees.find(tree => tree.nodes.some(node => node.id === root.id));
  if (!owner) throw new Error('Selected subnet was not found; the plan changed');
  const source = owner.nodes.find(node => node.id === root.id);
  if (source.children !== null || Subnet.parse(source.cidr).toString() !== root.subnet.toString()) {
    throw new Error('Selected subnet changed; Split To requires the matching saved leaf');
  }
  return owner;
}

// Use the real saved node representation, including internal metadata duplication.
export function prospectiveSplitPlan(plan, root) {
  const owner = splitPlanOwner(plan, root);
  const nodes = serializeForest([{ id: owner.forestId, tree: root }], [], [], {}).trees[0].nodes;
  return { ...plan, trees: plan.trees.map(tree => tree === owner
    ? { ...tree, nodes: tree.nodes.flatMap(node => node.id === root.id ? nodes : [node]) }
    : tree) };
}

// Budget the whole forest first; an impossible menu choice must never build a tree.
function checkBudget(plan, extraNodes, nextId) {
  const total = plan.trees.reduce((count, tree) => count + tree.nodes.length, 0) + extraNodes;
  if (total > MAX_CONFIG_NODES) throw new RangeError(`Config too large: ${total} nodes (max ${MAX_CONFIG_NODES})`);
  const maxId = plan.trees.reduce((max, tree) => Math.max(max, ...tree.nodes.map(node => node.id)), -1);
  if (!Number.isSafeInteger(nextId) || nextId <= maxId || !Number.isSafeInteger(nextId + extraNodes)) {
    throw new RangeError('Not enough safe node IDs for this split');
  }
}

// Each generated node repeats these strings, including internal nodes. A compact
// array costs less than their saved fields and counts JSON escapes and UTF-8 once.
// Manual names only grow, whereas automatic children replace the parent label.
function checkInheritedBytes(node, extraNodes, automatic) {
  const inherited = [node.notes ?? '', node.description ?? '', node.separator ?? '-'];
  if (!automatic) inherited.push(node.label ?? '');
  const bytes = new TextEncoder().encode(JSON.stringify(inherited)).length;
  if (bytes * (extraNodes + 1) > MAX_CONFIG_BYTES) {
    throw new RangeError('Config too large: saved file exceeds 8 MiB');
  }
}

// Reject stale targets before allocation; intermediate splits retain the ordinary
// child math and naming inheritance without changing the live tree or allocator.
export function prepareSplitTo(node, target, plan, nextId, automatic = false) {
  const { extraNodes } = splitToCounts(node, target);
  splitPlanOwner(plan, node);
  checkBudget(plan, extraNodes, nextId);
  checkInheritedBytes(node, extraNodes, automatic);
  const root = { ...node, children: null };
  let localId = nextId;
  const create = (subnet, parent) => ({ id: localId++, subnet, parent, children: null });
  const queue = [root];
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    if (current.subnet.prefix === target) continue;
    splitNodeWithFactory(current, create);
    initChildNames(current, automatic);
    if (current.color) current.children.forEach(child => { child.color = current.color; });
    queue.push(...current.children);
  }
  const error = configCapacityError(prospectiveSplitPlan(plan, root));
  if (error) throw new RangeError(error);
  return { root, nextId: localId, firstChildId: queue.find(child => child.subnet.prefix === target).id };
}
