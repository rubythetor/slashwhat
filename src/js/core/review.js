/*! © 2026 slashwhat. MIT License. */
// Keep detailed draft comparisons separate from compact responses.
import { Subnet } from './subnet.js';

const limit = 8;

// Exact identities matter when two sections intentionally use the same addresses.
function identity({forestId,nodeId,cidr}) {
  return {forestId,nodeId,cidr};
}

// CIDRs are nested or disjoint. A sorted sweep finds a containing leaf without
// generating all pairs of duplicates. Review new sections before existing issues.
function overlaps(rows, oldSections) {
  const ranges = rows.map(row => {
    const net = Subnet.parse(row.cidr);
    const start = net.isIPv4 ? BigInt(net.network.toNumber()) : (1n << 128n) + net.network.toBigInt();
    return {row,start,end:start + BigInt(net.totalHosts)};
  }).sort((a,b) => Number(a.start - b.start) || Number(b.end - a.end));
  const warnings = [], errors = [];
  let widest;
  for (const range of ranges) {
    if (widest && widest.end > range.start) {
      let proposed = range.row, existing = widest.row;
      if (existing.forestId > proposed.forestId) [proposed,existing] = [existing,proposed];
      const relationship = proposed.cidr === existing.cidr ? 'equal'
        : proposed === range.row ? 'contained-by' : 'contains';
      const target = oldSections.has(proposed.forestId) && oldSections.has(existing.forestId) ? warnings : errors;
      target.push({code:'OVERLAP',message:'Overlapping leaves',relationship,
        proposed:identity(proposed),existing:identity(existing)});
    }
    if (!widest || range.end > widest.end) widest = range;
  }
  return {errors,warnings};
}

// Compare stable IDs so duplicate CIDRs and renames are never conflated.
function diff(before, after, key) {
  const previous = new Map(before.map(row => [row[key],row]));
  const changes = [];
  for (const row of after) {
    const old = previous.get(row[key]);
    previous.delete(row[key]);
    if (JSON.stringify(old) !== JSON.stringify(row)) changes.push({before:old,after:row});
  }
  for (const row of previous.values()) changes.push({before:row});
  return changes;
}

// Compare Planner rows and settings without inferring usage from names or sizes.
export function review(leaves, plan, overlapping, baseline, initial) {
  const sections = plan.trees.map(({nodes,...section},position) => ({...section,position}));
  const previous = baseline?.leaves ?? leaves;
  const prior = new Map(previous.map(row => [row.nodeId,row]));
  const {warnings,errors} = overlapping.length
    ? overlaps(leaves,new Set((baseline?.sections ?? sections).map(row => row.forestId)))
    : {warnings:[],errors:[]};
  const families = new Set();
  for (const row of leaves) {
    const {vlan} = row;
    families.add(row.cidr.includes(':') ? 'IPv6' : 'IPv4');
    if (vlan && (!vlan.valid || vlan.warning)) {
      const old = prior.get(row.nodeId)?.vlan;
      const blocking = !vlan.valid && JSON.stringify(old) !== JSON.stringify(vlan);
      (blocking ? errors : warnings).push({code:vlan.valid ? 'RESERVED_VLAN' : 'INVALID_VLAN',
        message:vlan.error, ...identity(row)});
    }
  }
  const changes = diff(previous,leaves,'nodeId');
  // Sequential templates can renumber untouched networks when an earlier leaf splits.
  for (const { before, after } of changes) {
    if (before?.vlan?.valid && after?.vlan?.valid && before.vlan.value !== after.vlan.value) {
      warnings.push({ code: 'VLAN_CHANGED', ...identity(after), oldVlan: before.vlan.value,
        vlan: after.vlan.value, message: 'VLAN changed from ' + before.vlan.value + ' to ' + after.vlan.value });
    }
  }
  const sectionChanges = diff(baseline?.sections ?? sections,sections,'forestId');
  const fields = ['nameDisplay','vlanDisplay','layout','colorConfig','rangeDisplay','notesDisplay','numberDisplay'];
  const settings = initial ? diff(fields.map(id => ({id,value:initial[id]})),
    fields.map(id => ({id,value:plan[id]})),'id') : [];
  const summary = {families:[...families], leaves:leaves.length, sections:sections.length,
    changedLeaves:changes.length, changedSections:sectionChanges.length};
  return {errors,warnings,summary,changes,sectionChanges,settings,sections,leaves};
}

// Keep arbitrarily long metadata out of the default result and expose truncation.
function concise(row) {
  const {name,totalHosts,usableHosts,vlan} = row;
  return {...identity(row),name:name.length > 80 ? name.slice(0,79) + '…' : name,
    totalHosts,usableHosts,vlan:vlan?.value ?? null};
}

// The first page remains readable even when a single split creates thousands of rows.
export function compact(data, inspecting = false) {
  const {warnings,summary,leaves,changes,sectionChanges} = data;
  const info = { warnings: warnings.slice(0, limit), warningCount: warnings.length, summary };
  if (inspecting) return {...info,truncated:leaves.length > limit || warnings.length > limit,leaves:leaves.slice(0,limit).map(concise)};
  return {...info,changes:changes.slice(0,limit).map(({before,after}) => ({
    ...concise(after ?? before), oldName:before?.name.slice(0,80), removed:!after || undefined,
    oldVlan:before && after && before.vlan?.value !== after.vlan?.value ? before.vlan?.value ?? null : undefined
  })), settings:data.settings.map(change => change.after.id),
  sections:sectionChanges.slice(0,limit).map(({before,after}) => ({
    forestId:(after ?? before).forestId, cidr:(after ?? before).rootCIDR,
    oldName:before?.name.slice(0,80),name:after?.name.slice(0,80),removed:!after || undefined
  })),
  truncated:changes.length > limit || sectionChanges.length > limit || warnings.length > limit};
}
