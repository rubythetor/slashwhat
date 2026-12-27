import test from 'node:test';
import assert from 'node:assert/strict';
import { Subnet } from '../src/js/core/subnet.js';
import { buildTreeKeepingIds,splitNode,getLeaves,getNextNodeId,setNextNodeId } from '../src/js/core/splitter.js';
import { initNodeName,initChildNames } from '../src/js/core/naming.js';
import { prepareSplitTo } from '../src/js/core/split-to.js';
import { serializeForest,deserializeConfig } from '../src/js/core/config.js';
import { computeTreeVlanValues } from '../src/js/views/table-view-model.js';
import { buildCsv } from '../src/js/views/csv-export.js';

for(const template of ['{seq 100:1}','{o4}+{mask}','1002','{id}','{o3']) for(const override of [false,true]) test(`batch VLAN and CSV equal binary reference: ${template} ${override?'section':'global'}`,()=>{
  setNextNodeId(0);
  const roots=['192.0.2.0/24','198.51.100.0/24','2001:db8::/64'].map(c=>buildTreeKeepingIds(Subnet.parse(c)));
  roots.forEach(initNodeName);splitNode(roots[0]);initChildNames(roots[0],false);
  const ds={rangeDisplay:{},numberDisplay:{},nameDisplay:{mode:'manual'},vlanDisplay:{template:override?'200':template}};
  const entries=roots.map((tree,id)=>({id,tree,collapsed:false,sectionId:id===1?'bad':'2',vlanTemplate:override&&id===0?template:''}));
  const leavesBefore=getLeaves(entries[0].tree);leavesBefore[0].vlanTemplate='4095';
  const before=computeTreeVlanValues(entries[0],leavesBefore,ds.vlanDisplay,true);
  const plan=serializeForest(entries,[],[],ds),next=getNextNodeId();
  const binary=deserializeConfig(plan).entries;setNextNodeId(next);
  const selected=leavesBefore[0];const candidate=prepareSplitTo(selected,27,plan,next,false);
  selected.children=candidate.root.children;selected.children.forEach(n=>n.parent=selected);setNextNodeId(candidate.nextId);
  const queue=[getLeaves(binary[0].tree)[0]];
  for(let i=0;i<queue.length;i++){const n=queue[i];if(n.subnet.prefix===27)continue;splitNode(n);initChildNames(n,false);queue.push(...n.children);}
  const values=entries.map(entry=>computeTreeVlanValues(entry,getLeaves(entry.tree),ds.vlanDisplay,true));
  assert.deepEqual(values,binary.map(entry=>computeTreeVlanValues(entry,getLeaves(entry.tree),ds.vlanDisplay,true)));
  if(template==='{seq 100:1}') {assert.equal(before[1].value,101);assert.equal(values[0][4].value,104);}
  const columns=['subnet','name','vlan','notes'];
  const csv=buildCsv(entries,entries.flatMap(e=>getLeaves(e.tree)),columns,new Set(columns),ds);
  assert.equal(csv,buildCsv(binary,binary.flatMap(e=>getLeaves(e.tree)),columns,new Set(columns),ds));
  const saved=serializeForest(entries,columns,columns,ds),restored=deserializeConfig(saved).entries;
  assert.equal(csv,buildCsv(restored,restored.flatMap(e=>getLeaves(e.tree)),columns,new Set(columns),ds));
});
