import test from 'node:test';
import assert from 'node:assert/strict';
const batch = await import('../src/js/core/split-to.js').catch(() => ({}));
import { Subnet } from '../src/js/core/subnet.js';
import { buildTreeKeepingIds, splitNode, getLeaves, setNextNodeId } from '../src/js/core/splitter.js';
import * as splitter from '../src/js/core/splitter.js';
const getNextNodeId=()=>splitter.getNextNodeId();
import { initChildNames, buildDisplayName } from '../src/js/core/naming.js';
import { serializeForest, deserializeConfig } from '../src/js/core/config.js';
import { MAX_CONFIG_BYTES, configCapacityError, encodeConfig } from '../src/js/core/config-limits.js';

function fixture(cidr='192.0.2.0/24') {
  setNextNodeId(0);
  const node=buildTreeKeepingIds(Subnet.parse(cidr));
  Object.assign(node,{label:'Servers',separator:':',description:'Desc ☃',notes:'Notes 🐈',color:'#123456',vlanTemplate:'{seq 100:1}'});
  const plan=serializeForest([{id:0,tree:node,collapsed:false}],[],[],{nameDisplay:{mode:'manual'}});
  return {node,plan};
}
function projection(node,automatic) {
  return {cidr:node.subnet.toString(),name:buildDisplayName(node,{mode:automatic?'automatic':'manual'}),label:node.label,
    separator:node.separator,notes:node.notes,description:node.description,color:node.color,vlanTemplate:node.vlanTemplate,
    children:node.children?.map(n=>projection(n,automatic))??null};
}

test('detached splitting is available',()=> assert.equal(typeof batch.prepareSplitTo,'function'));

test('IPv4 targets through /30 have exact counts without bitwise overflow',()=>{
  const {node}=fixture('0.0.0.0/0');
  assert.deepEqual(batch.splitToCounts(node,30),{leaves:1073741824,extraNodes:2147483646});
  assert.equal(batch.canSplitTo(node),true);
  for(const cidr of ['192.0.2.0/30','192.0.2.0/31','192.0.2.1/32','2001:db8::/64']) assert.equal(batch.canSplitTo(fixture(cidr).node),false);
  assert.equal(batch.canSplitTo(null),false);
});

test('previews leave the live tree and allocator unchanged',()=>{
  const {node,plan}=fixture(); const before=JSON.stringify(plan); const next=getNextNodeId();
  const result=batch.prepareSplitTo(node,26,plan,next,false);
  assert.equal(node.children,null); assert.equal(getNextNodeId(),next); assert.equal(JSON.stringify(plan),before);
  assert.equal(result.root.id,node.id); assert.equal(result.nextId,next+6);
  assert.deepEqual(getLeaves(result.root).map(n=>n.subnet.toString()),['192.0.2.0/26','192.0.2.64/26','192.0.2.128/26','192.0.2.192/26']);
  const all=[result.root]; for(let i=0;i<all.length;i++) if(all[i].children){for(const c of all[i].children){assert.equal(c.parent,all[i]);all.push(c);}}
  assert.equal(new Set(all.map(n=>n.id)).size,7);
});

for(const automatic of [false,true]) for(const label of ['Servers','']) test(`metadata equals repeated binary splitting: ${automatic?'automatic':'manual'} ${label||'unnamed'}`,()=>{
  const {node,plan}=fixture(); node.label=label; plan.trees[0].nodes[0].label=label;
  const candidate=batch.prepareSplitTo(node,27,plan,getNextNodeId(),automatic);
  const queue=[node];
  for(let i=0;i<queue.length;i++) {const n=queue[i];if(n.subnet.prefix===27)continue;splitNode(n);initChildNames(n,automatic);if(n.color) for(const c of n.children)c.color=n.color;queue.push(...n.children);}
  assert.deepEqual(projection(candidate.root,automatic),projection(node,automatic));
});

test('invalid, IPv6, terminal and nonleaf targets reject without allocation',()=>{
  const {node,plan}=fixture();const next=getNextNodeId();
  for(const target of [24,23,31,32,26.5,NaN,'26']) assert.throws(()=>batch.prepareSplitTo(node,target,plan,next),/target/i);
  assert.throws(()=>batch.prepareSplitTo(fixture('2001:db8::/64').node,65,plan,next),/IPv4|eligible/i);
  splitNode(node);assert.equal(batch.canSplitTo(node),false);
  assert.throws(()=>batch.prepareSplitTo(node,26,plan,getNextNodeId()),/leaf|eligible/i);
});

test('4095 nodes fit; another collapsed section makes 4097 reject before subnet math',()=>{
  const {node,plan}=fixture('10.0.0.0/19');
  const result=batch.prepareSplitTo(node,30,plan,getNextNodeId());
  assert.equal(getLeaves(result.root).length,2048);
  assert.equal(configCapacityError(batch.prospectiveSplitPlan(plan,result.root)),null);
  plan.trees.push({collapsed:true,nodes:[{id:9000},{id:9001}]});
  node.subnet.split=()=>{throw new Error('must not allocate');};
  assert.throws(()=>batch.prepareSplitTo(node,30,plan,getNextNodeId()),/4097.*4095/);
  const big=fixture('10.0.0.0/18');big.node.subnet.split=()=>{throw new Error('must not allocate');};
  assert.throws(()=>batch.prepareSplitTo(big.node,30,big.plan,getNextNodeId()),/8191/);
});

test('unsafe identifiers and missing selected IDs are rejected',()=>{
  const {node,plan}=fixture();
  for(const id of [-1,1.5,NaN,Number.MAX_SAFE_INTEGER-2]) assert.throws(()=>batch.prepareSplitTo(node,26,plan,id),/ID|identifier/);
  const empty={...plan,trees:[]};assert.throws(()=>batch.prepareSplitTo(node,26,empty,1),/changed|found/);
});

// A stale leaf must not replace an internal node and orphan its existing children.
test('stale leaf previews reject before allocation when the saved node was split', () => {
  const { node } = fixture();
  const stale = { ...node };
  splitNode(node);
  const plan = serializeForest([{ id: 0, tree: node }], [], [], {});
  const next = getNextNodeId();
  const before = JSON.stringify(plan);
  assert.throws(() => batch.prepareSplitTo(stale, 26, plan, next), /changed|leaf/);
  assert.equal(JSON.stringify(plan), before);
  assert.equal(getNextNodeId(), next);
  assert.equal(getLeaves(node).length, 2);
});

// Reused IDs from another loaded plan are not proof that the selected range matches.
test('a preview rejects a different CIDR with the same saved node ID', () => {
  const { node, plan } = fixture();
  const other = { ...node, subnet: Subnet.parse('198.51.100.0/24') };
  assert.throws(() => batch.prepareSplitTo(other, 26, plan, getNextNodeId()), /changed|match/);
});

test('split candidates preserve nested sibling topology on round trip', () => {
  const { node } = fixture();
  splitNode(node);
  initChildNames(node, true);
  const selected = node.children[1];
  const plan = serializeForest([{ id: 0, tree: node }], [], [], {});
  const result = batch.prepareSplitTo(selected, 27, plan, getNextNodeId(), true);
  const restored = deserializeConfig(batch.prospectiveSplitPlan(plan, result.root));
  assert.deepEqual(getLeaves(restored.entries[0].tree).map(leaf => leaf.subnet.toString()), [
    '192.0.2.0/25', '192.0.2.128/27', '192.0.2.160/27', '192.0.2.192/27', '192.0.2.224/27',
  ]);
  assert.equal(selected.children, null);
});

// Guard the first split so a regression cannot allocate hundreds of MiB in the test runner.
test('oversized inherited text rejects before creating any candidate children', () => {
  for (const [field, value] of [
    ['notes', 'x'.repeat(100 * 1024)], ['description', '🦊'.repeat(600)],
    ['separator', '\n'.repeat(1100)], ['label', 'x'.repeat(2200)],
  ]) {
    const { node, plan } = fixture('10.0.0.0/19');
    node[field] = plan.trees[0].nodes[0][field] = value;
    node.subnet.split = () => assert.fail('allocated before byte check');
    assert.throws(() => batch.prepareSplitTo(node, 30, plan, getNextNodeId()), /8 MiB/);
  }
});

test('automatic numbering does not multiply the root label in the byte estimate', () => {
  const { node, plan } = fixture('10.0.0.0/19');
  node.label = plan.trees[0].nodes[0].label = 'x'.repeat(2200);
  assert.equal(batch.prepareSplitTo(node, 30, plan, getNextNodeId(), true).nextId, 4095);
});

test('exact saved UTF8 capacity includes inherited metadata at internal levels',()=>{
  const {node,plan}=fixture('192.0.2.0/29');
  node.notes='🦊'.repeat(700000);plan.trees[0].nodes[0].notes=node.notes;
  assert.equal(configCapacityError(plan),null);
  assert.ok(new TextEncoder().encode(encodeConfig(plan)).length<MAX_CONFIG_BYTES);
  const next=getNextNodeId();assert.throws(()=>batch.prepareSplitTo(node,30,plan,next),/8 MiB/);
  assert.equal(node.children,null);assert.equal(getNextNodeId(),next);
});

test('candidate plan round-trips without schema changes or losing other sections',()=>{
  const {node,plan}=fixture();plan.trees.push({...plan.trees[0],forestId:1,nodes:[{...plan.trees[0].nodes[0],id:77,cidr:'198.51.100.0/24'}]});
  setNextNodeId(78);const result=batch.prepareSplitTo(node,26,plan,getNextNodeId());const saved=batch.prospectiveSplitPlan(plan,result.root);
  assert.deepEqual(saved.trees[1],plan.trees[1]);
  const restored=deserializeConfig(saved);assert.equal(getLeaves(restored.entries[0].tree).length,4);assert.equal(restored.entries[1].tree.id,77);
});

test('a candidate fits exactly 8 MiB and the next inherited byte rejects',()=>{
  const {node,plan}=fixture('192.0.2.0/29');const next=getNextNodeId();
  node.notes='';plan.trees[0].nodes[0].notes='';
  const empty=batch.prepareSplitTo(node,30,plan,next);
  const base=new TextEncoder().encode(encodeConfig(batch.prospectiveSplitPlan(plan,empty.root))).length;
  const length=Math.floor((MAX_CONFIG_BYTES-base)/3),remaining=MAX_CONFIG_BYTES-base-3*length;
  node.notes='x'.repeat(length);plan.trees[0].nodes[0].notes=node.notes;plan.trees[0].notes='x'.repeat(remaining);
  const exact=batch.prepareSplitTo(node,30,plan,next);
  assert.equal(new TextEncoder().encode(encodeConfig(batch.prospectiveSplitPlan(plan,exact.root))).length,MAX_CONFIG_BYTES);
  node.notes+='x';plan.trees[0].nodes[0].notes=node.notes;
  assert.throws(()=>batch.prepareSplitTo(node,30,plan,next),/8 MiB/);
  assert.equal(node.children,null);assert.equal(getNextNodeId(),next);
});
