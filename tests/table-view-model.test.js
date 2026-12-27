import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Subnet } from '../src/js/core/subnet.js';
import { DEFAULT_COLOR_CONFIG } from '../src/js/core/color-themes.js';
import { buildTreeKeepingIds, setNextNodeId, splitNode } from '../src/js/core/splitter.js';
import { buildTableViewModel } from '../src/js/views/table-view-model.js';
import { computeJoinBars } from '../src/js/views/join-render.js';

beforeEach(() => setNextNodeId(0));

function entry(id, cidr, collapsed = false) {
  return {
    id,
    tree: buildTreeKeepingIds(Subnet.parse(cidr)),
    collapsed,
    sectionId: '',
    vlanTemplate: '',
  };
}

function settings(overrides = {}) {
  return {
    colorConfig: { ...DEFAULT_COLOR_CONFIG },
    vlanDisplay: { template: '', presetName: '' },
    showWarnings: false,
    showTooltips: false,
    ...overrides,
  };
}

describe('buildTableViewModel', () => {
  it('reuses overlap data across metadata and split edits, invalidating changed roots or membership', () => {
    const sections = [entry(1, '10.0.0.0/8'), entry(2, '10.1.0.0/16'), entry(3, '192.0.2.0/24')];
    const model = previous => buildTableViewModel([...sections], settings({ showWarnings: true }),
      new Set(), false, { previousWarnings: previous }).warnings;
    const first = model();
    sections[0].name = 'Office';
    sections[1].tree.notes = 'Updated';
    splitNode(sections[0].tree);
    const edited = model(first);
    assert.equal(edited.overlappingIds, first.overlappingIds);
    assert.deepEqual(edited.relatedEntries(1).map(e => e.id), [2]);
    sections[1] = entry(2, '192.0.2.128/25');
    const replaced = model(edited);
    assert.deepEqual(replaced.overlappingIds, new Set([2, 3]));
    sections.pop();
    assert.equal(model(replaced).overlappingIds.size, 0);
  });

  it('uses one join column for an empty forest', () => {
    const model = buildTableViewModel([], settings(), new Set(['join']), true);
    assert.equal(model.globalMaxDepth, 1);
    assert.equal(model.trees.length, 0);
  });

  it('aligns mixed-depth IPv4 and IPv6 trees to one global depth', () => {
    const ipv4 = entry(1, '10.0.0.0/8');
    const ipv6 = entry(2, '2001:db8::/32');
    splitNode(ipv4.tree);
    splitNode(ipv4.tree.children[0]);
    splitNode(ipv6.tree);
    const model = buildTableViewModel([ipv4, ipv6], settings(), new Set(['join']), true);
    assert.equal(model.globalMaxDepth, 3);
    assert.equal(model.treeById.get(1).leaves.length, 3);
    assert.equal(model.treeById.get(2).leaves.length, 2);
    assert.equal(model.treeById.get(2).joinGrid[0].length, 3);
  });

  it('skips tree traversal and join computation for collapsed entries', () => {
    const collapsed = entry(1, '10.0.0.0/8', true);
    let leafCalls = 0;
    let barCalls = 0;
    const helpers = {
      getLeaves: () => { leafCalls++; return []; },
      computeJoinBars: () => { barCalls++; return { bars: [], maxDepth: 0 }; },
      assignRowColors: () => [],
      computeVlan: () => null,
    };
    const model = buildTableViewModel([collapsed], settings(), new Set(), true, helpers);
    assert.equal(leafCalls, 0);
    assert.equal(barCalls, 0);
    assert.equal(model.treeById.get(1).leaves.length, 0);
  });

  it('computes join bars once per expanded tree', () => {
    const first = entry(1, '10.0.0.0/8');
    const second = entry(2, '172.16.0.0/12');
    let calls = 0;
    const helpers = {
      getLeaves: tree => tree.children ? tree.children : [tree],
      computeJoinBars: (tree, leaves) => { calls++; return computeJoinBars(tree, leaves); },
      assignRowColors: leaves => leaves.map(() => '#000000'),
      computeVlan: () => null,
    };
    buildTableViewModel([first, second], settings(), new Set(), true, helpers);
    assert.equal(calls, 2);
  });

  it('computes inherited and section VLANs without mutating leaf nodes', () => {
    const inherited = entry(1, '10.0.5.0/24');
    inherited.sectionId = '2';
    const local = entry(2, '10.0.7.0/24');
    local.vlanTemplate = '{o3}+100';
    const ds = settings({ vlanDisplay: { template: '{o3}', presetName: '' } });
    const model = buildTableViewModel([inherited, local], ds, new Set(['vlan']), true);
    assert.equal(model.treeById.get(1).vlanValues[0].value, 5);
    assert.equal(model.treeById.get(2).vlanValues[0].value, 107);
    assert.equal('_vlanComputed' in inherited.tree, false);
    assert.equal('_vlanComputed' in local.tree, false);
  });

  it('skips overlap work when warnings are disabled and includes it when enabled', () => {
    const first = entry(1, '10.0.0.0/8');
    const second = entry(2, '10.1.0.0/16');
    let calls = 0;
    const helpers = {
      getLeaves: tree => [tree],
      computeJoinBars: () => ({ bars: [], maxDepth: 0 }),
      assignRowColors: () => ['#000000'],
      computeVlan: () => null,
      buildOverlapIndex: () => { calls++; return { overlappingIds: new Set([1, 2]) }; },
    };
    const hidden = buildTableViewModel([first, second], settings(), new Set(), false, helpers);
    assert.equal(hidden.warnings, null);
    assert.equal(calls, 0);
    const shown = buildTableViewModel(
      [first, second], settings({ showWarnings: true, showTooltips: true }), new Set(), false, helpers
    );
    assert.deepEqual([...shown.warnings.overlappingIds], [1, 2]);
    assert.equal(shown.warnings.showTooltips, true);
    assert.equal(calls, 1);
  });
});

// Stored whitespace-only overrides follow the same inheritance rule as editor clears.
it('inherits the global template from an empty normalized override',()=>{
 const section=entry(1,'10.0.5.0/24');section.vlanTemplate=' \t ';
 const model=buildTableViewModel([section],settings({vlanDisplay:{template:' 105 '}}),new Set(['vlan']),true);
 assert.equal(model.trees[0].vlanValues[0].value,105);
 assert.equal(section.vlanTemplate,' \t ');
});
