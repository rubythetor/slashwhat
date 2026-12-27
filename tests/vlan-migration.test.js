import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeVlanMigration } from '../src/js/core/vlan-migration.js';
import { buildTreeKeepingIds, setNextNodeId } from '../src/js/core/splitter.js';
import { Subnet } from '../src/js/core/subnet.js';

// Golden values are from the independently audited runtime, not the repaired evaluator.
export function fixture(template='',global='') {
 return {app:'slashwhat',version:2,vlanDisplay:{template:global},trees:[{forestId:0,sectionId:'2',vlanTemplate:template,collapsed:true,nodes:[{id:90,cidr:'10.0.5.128/26',children:null}]}]};
}
test('migration identifies only canonical result changes without mutating IDs or source', () => {
 for (const [formula,oldValue,newValue,code] of [['{o3}2*3',103,156,''],['100++2',102,null,'syntax'],['9007199254740993-9007199254740992+1',1,null,'precision'],['   ',null,105,'']]) {
  const json=fixture(formula,'105'),before=JSON.stringify(json);
  setNextNodeId(7);
  const report=analyzeVlanMigration(json);
  assert.equal(report.required,true,formula); assert.equal(report.changes.length,1);
  assert.equal(report.changes[0].old.value,oldValue);assert.equal(report.changes[0].next.value,newValue);assert.equal(report.changes[0].next.code,code);
  assert.equal(JSON.stringify(json),before);
  assert.equal(buildTreeKeepingIds(Subnet.parse('192.0.2.0/24')).id,7);
 }
 for(const formula of ['{o3}','{id}*100+{o3}','{id}+{o3}','{seq 100:1}','{o3}+100','{o4}+{mask}','{id}','{mask}','1002','{o3','']) assert.equal(analyzeVlanMigration(fixture(formula)).required,false,formula);
});
test('structural rejection precedes analysis and corrected files need no review',()=>{
 assert.throws(()=>analyzeVlanMigration({app:'slashwhat',version:2,trees:[]}),/empty/);
 const json=fixture('{o3}2*3');json.version=3;json.vlanMacroVersion=2;
 assert.deepEqual(analyzeVlanMigration(json),{required:false,changes:[]});
});

// Raw flattened storage order differs from leaf traversal; sequence comparison must follow children.
test('migration traverses split sections in leaf order, including IPv6 and hidden VLANs',async()=>{
 const {splitNode}=await import('../src/js/core/splitter.js');
 const {serializeForest}=await import('../src/js/core/config.js');
 const tree=buildTreeKeepingIds(Subnet.parse('10.0.5.0/24'));splitNode(tree);splitNode(tree.children[0]);
 const json=serializeForest([{id:0,tree,collapsed:true,vlanTemplate:'{seq 100:1}2*3',sectionId:'2'}],['subnet'],['subnet'],{});
 json.version=2;delete json.vlanMacroVersion;
 const report=analyzeVlanMigration(json);
 assert.deepEqual(report.changes.map(c=>c.subnet),['10.0.5.0/26','10.0.5.64/26','10.0.5.128/25']);
 assert.deepEqual(report.changes.map(c=>c.old.value),[2003,2023,2043]);
 assert.deepEqual(report.changes.map(c=>c.next.value),[3006,3036,3066]);
 const v6=fixture('{o3}');v6.trees[0].nodes[0].cidr='2001:db8::/64';assert.equal(analyzeVlanMigration(v6).required,false);
 const missing=fixture('{id}');missing.trees[0].sectionId='';assert.equal(analyzeVlanMigration(missing).required,false);
});
