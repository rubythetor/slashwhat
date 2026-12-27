import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportCsv } from '../src/js/views/csv-export.js';
import { Subnet } from '../src/js/core/subnet.js';
import { buildTreeKeepingIds, splitNode, getLeaves } from '../src/js/core/splitter.js';
import { fakeDocument } from './helpers/fake-dom.js';

// Capture the real download payload so status, column scope and row order share one contract.
async function csv(entries, leaves, cols = ['subnet','vlan']) {
  const prior = { document:globalThis.document, setTimeout:globalThis.setTimeout, create:URL.createObjectURL, revoke:URL.revokeObjectURL };
  let blob;
  globalThis.document = fakeDocument();
  globalThis.setTimeout = () => 0;
  URL.createObjectURL = value => { blob = value; return 'blob:fixture'; };
  URL.revokeObjectURL = () => {};
  try {
    exportCsv(entries, leaves, cols, new Set(cols), {rangeDisplay:{},numberDisplay:{},nameDisplay:{mode:'manual'},vlanDisplay:{template:'105'},showWarnings:false});
    return await blob.text();
  } finally { globalThis.document=prior.document; globalThis.setTimeout=prior.setTimeout; URL.createObjectURL=prior.create; URL.revokeObjectURL=prior.revoke; }
}
// Synthetic trees avoid dependence on mutable application state or production data.
function entry(template) { return {tree:buildTreeKeepingIds(Subnet.parse('10.0.5.0/24')), vlanTemplate:template, sectionId:'2'}; }

test('CSV distinguishes errors and warnings only when exported VLAN rows need status', async () => {
  const invalid=entry('4095'), warning=entry('1002'), valid=entry('105'), unset=entry('');
  const data=await csv([invalid,warning,valid], [invalid.tree,warning.tree,valid.tree]);
  assert.match(data, /^Subnet,VLAN,VLAN Status,VLAN Message\n/);
  assert.match(data, /10.0.5.0\/24,,error,VLAN 4095 out of range/);
  assert.match(data, /10.0.5.0\/24,1002,warning/);
  assert.match(data, /10.0.5.0\/24,105,valid,$/);
  assert.equal((await csv([valid], [valid.tree])).split('\n')[0], 'Subnet,VLAN');
  assert.equal((await csv([invalid], [invalid.tree],['subnet'])).split('\n')[0], 'Subnet');
  assert.equal((await csv([invalid,valid], [valid.tree])).split('\n')[0], 'Subnet,VLAN');
  assert.ok(unset);
});
test('filtered export retains the full section sequence index', async () => {
  const section=entry('{seq 100:1}'); splitNode(section.tree);
  assert.equal((await csv([section],getLeaves(section.tree).slice(1))).split('\n')[1], '10.0.5.128/25,101');
});

// Status shape is determined by the exported rows, while every sequence keeps its tree index.
test('mixed error, unset and valid statuses preserve text quoting and column order', async () => {
 const {buildCsv}=await import('../src/js/views/csv-export.js');
 const invalid=entry('{id}'),unset=entry(''),valid=entry('105');invalid.sectionId='';
 valid.tree.description='=SUM(A1),"quoted"\nline';
 const ds={rangeDisplay:{},numberDisplay:{},nameDisplay:{mode:'manual'},vlanDisplay:{template:''},showWarnings:false};
 const data=buildCsv([invalid,unset,valid],[valid.tree,unset.tree,invalid.tree],['desc','vlan','subnet'],new Set(['desc','vlan','subnet']),ds);
 assert.match(data,/^Description,VLAN,Subnet,VLAN Status,VLAN Message/);
 assert.match(data,/"'=SUM\(A1\),""quoted""\nline",105,10.0.5.0\/24,valid,/);
 assert.match(data,/,,10.0.5.0\/24,unset,/);
 assert.match(data,/,,10.0.5.0\/24,error,\{id\}: set a section ID/);
});
