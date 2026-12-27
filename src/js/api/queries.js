/*! © 2026 slashwhat. MIT License. */
// Return serializable values even for IPv6 counts beyond safe integer precision.
import { getEntries, computeAllOverlaps } from '../core/forest.js';
import { getLeaves } from '../core/splitter.js';
import { computeVlan } from '../core/vlan-macro.js';
import { buildDisplayName } from '../core/naming.js';
import { actions } from './commands.js';

// Only the durable file format is useful outside the editor.
export function readPlan(snapshot) {
  const plan = JSON.parse(snapshot());
  delete plan._runtimeLayout;
  return plan;
}

// Include hidden and collapsed leaves in the same order as the table.
export function getSubnets(plan, metadata = false) {
  return getEntries().flatMap(entry => {
    const template = entry.vlanTemplate || plan.vlanDisplay.template;
    return getLeaves(entry.tree).map((node, index) => ({
      forestId: entry.id, nodeId: node.id, parentId: node.parent?.id ?? null,
      cidr: node.subnet.toString(), label: node.label, name: buildDisplayName(node, plan.nameDisplay),
      ...(metadata && { label:node.label ?? '', separator:node.separator ?? '-', notes:node.notes ?? '',
        description:node.description ?? '', color:node.color ?? null }),
      totalHosts: String(node.subnet.totalHosts), usableHosts: String(node.subnet.usableHosts),
      vlan: template ? computeVlan(template, node.subnet, entry.sectionId, index) : null,
    }));
  });
}

// Return section IDs instead of materializing every overlapping pair.
export function getOverlaps() {
  return [...computeAllOverlaps(getEntries())];
}

// Keep help discoverable without fetching documentation or embedding executable snippets.
export function help() {
  return {
    contractVersion: 3,
    actions: { ...actions },
    queries: ['inspect()', 'details(proposalId)', 'getPlan()', 'getSubnets()', 'getOverlaps()', 'revision'],
    share: 'await createLink({expectedRevision}) returns a snapshot URL for the applied plan. Anyone with it can read the entire plan.',
    files: 'saveConfig() and exportCsv() download and return text. loadConfig(configOrText, {expectedRevision}) replaces the plan. Check pending for migration review. reset() asks for confirmation. Call separately from commands.',
    usage: 'propose(command or array, {expectedRevision}), review details(proposalId), then apply(proposalId). New overlaps require a fresh proposal with allowOverlap:true.',
    limits: '256 commands, 4095 nodes, 8 MiB. Hosts shows usable addresses. Choose prefixes before splitting.',
    example: { action: 'add', cidr: '192.0.2.0/24', name: 'Lab' },
    fields: 'IDs and prefixes are integers. ? means optional. sectionId is a digit string. Use null to clear color.',
    split: 'Omit prefix for binary splits. Split To accepts longer IPv4 prefixes through /30.',
    editNode: 'Edit leaf fields. Ancestor names and separators require visible automatic name segments.',
    join: 'Use the parent nodeId and supply any conflicting label, description or notes.',
    move: '-1 moves up, 1 moves down.',
    setNaming: 'manual or automatic. Automatic uses convert by default, or clear.',
    history: 'undo() and redo() each restore one transaction. subscribe(fn) returns an unsubscribe function.',
  };
}
