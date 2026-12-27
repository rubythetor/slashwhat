import test from 'node:test';
import assert from 'node:assert/strict';
const actionsModule = await import('../src/js/views/split-to-actions.js').catch(()=>({}));
import { Subnet } from '../src/js/core/subnet.js';
import { buildTreeKeepingIds, getLeaves, getNextNodeId, setNextNodeId, findNodeById } from '../src/js/core/splitter.js';
import { serializeForest, deserializeConfig } from '../src/js/core/config.js';
import { createApplication } from '../src/js/api/application.js';import { replaceForest } from '../src/js/core/forest.js';
import { createUndoManager } from '../src/js/core/undo.js';
import { configCapacityError } from '../src/js/core/config-limits.js';

function harness(reject=false, failure=null) {
  setNextNodeId(0);let entries=[{id:0,collapsed:false,tree:buildTreeKeepingIds(Subnet.parse('192.0.2.0/24'))}];let nameDisplay={mode:'manual'};
  replaceForest(entries);
  const history=createUndoManager(8);const renders=[];const pending=new Map();let scheduled=0,saved=0;
  const snapshot=()=>{const p=serializeForest(entries,[],[],{nameDisplay});delete p.exportedAt;if(failure==='snapshot'&&entries[0].tree.children)throw new Error('snapshot failed');return JSON.stringify(p);};
  const restore=s=>{entries=deserializeConfig(JSON.parse(s)).entries;replaceForest(entries);};
  const {controller,dispatch}=createApplication({history,snapshot,restore,applySettings() {},validate:s=>{if(failure==='validate')throw new Error('validate failed');return reject?'rejected':configCapacityError(JSON.parse(s));},
    render:r=>{if(failure==='render')throw new Error('render failed');renders.push(r);},persist:()=>saved++,schedule:cb=>{pending.set(++scheduled,cb);return scheduled;},cancel:id=>pending.delete(id)});
  const actions=actionsModule.createSplitToActions({getNode:id=>findNodeById(entries[0].tree,id),getSnapshot:snapshot,
    dispatch});
  return {actions,snapshot,restore,history,renders,pending,controller,get root(){return entries[0].tree;},get saved(){return saved;},setAutomatic(){nameDisplay={mode:'automatic'};},get scheduled(){return scheduled;}};
}

test('batch transactions are available',()=>assert.equal(typeof actionsModule.createSplitToActions,'function'));

test('preview/open do not record history; an entire batch uses one Undo and persistence request',()=>{
  const h=harness();const original=h.snapshot();const token=h.actions.capture(0);
  assert.equal(h.actions.preview(token,26).allowed,true);assert.equal(h.snapshot(),original);assert.equal(h.scheduled,0);
  let focused;const result=h.actions.apply(token,26,id=>focused=id);
  assert.equal(result.changed,true);assert.equal(getLeaves(h.root).length,4);assert.equal(focused,getLeaves(h.root)[0].id);
  assert.equal(h.renders.length,1);assert.equal(h.scheduled,1);assert.equal(getNextNodeId(),7);
  const expanded=h.snapshot();h.restore(h.history.undo(expanded));assert.equal(h.snapshot(),original);
  h.restore(h.history.redo(h.snapshot()));assert.equal(h.snapshot(),expanded);
  assert.equal(h.history.undo(h.history.undo(expanded)),null);
});

test('stale whole-plan settings, allocator or disappeared leaf never apply',()=>{
  for(const change of ['settings','allocator','leaf']){
    const h=harness();const token=h.actions.capture(0);
    if(change==='settings')h.setAutomatic();if(change==='allocator')setNextNodeId(100);if(change==='leaf')h.root.id=9;
    const before=h.snapshot(),next=getNextNodeId();
    const result=h.actions.apply(token,26);assert.equal(result.changed,false);assert.equal(result.rejected,true);
    assert.match(result.error,/changed|stale/);assert.equal(h.snapshot(),before);assert.equal(getNextNodeId(),next);assert.equal(h.scheduled,0);
  }
});

test('invalid target and scratch construction exception leave the transaction untouched',()=>{
  const h=harness();const before=h.snapshot();const token=h.actions.capture(0),next=getNextNodeId();
  assert.equal(h.actions.apply(token,32).rejected,true);
  h.root.subnet.split=()=>{throw new Error('construction failed');};
  assert.match(h.actions.apply(token,26).error,/construction failed/);
  assert.equal(h.snapshot(),before);assert.equal(getNextNodeId(),next);assert.equal(h.scheduled,0);assert.equal(h.renders.length,0);
});

test('controller rejection restores the exact allocator and does not replace pending saves',()=>{
  const h=harness(true);setNextNodeId(77);const next=getNextNodeId(),before=h.snapshot();const token=h.actions.capture(0);
  h.controller.requestPersistence();const pending=[...h.pending.keys()];
  const result=h.actions.apply(token,26);
  assert.equal(result.rejected,true);assert.equal(h.snapshot(),before);assert.equal(getNextNodeId(),next);
  assert.deepEqual([...h.pending.keys()],pending);assert.equal(h.history.undo(before),null);
});

test('repeated batches remain distinct actions',()=>{
  const h=harness();h.actions.apply(h.actions.capture(0),25);const first=h.snapshot();
  const leaf=getLeaves(h.root)[0];h.actions.apply(h.actions.capture(leaf.id),27);const second=h.snapshot();
  assert.equal(getLeaves(h.root).length,5);assert.equal(h.history.undo(second),first);
});

for(const failure of ['render','focus','snapshot','validate']) test(`exception in ${failure} preserves existing Redo and pending persistence`,()=>{
  const h=harness(false,failure);const before=h.snapshot();
  h.history.push('older');h.history.undo(before);assert.equal(h.history.canRedo(),true);
  h.controller.requestPersistence();const pending=[...h.pending.keys()];const next=getNextNodeId();
  const outcome=h.actions.apply(h.actions.capture(0),26,()=>{if(failure==='focus')throw new Error('focus failed');});
  assert.equal(outcome.rejected,true);assert.equal(h.snapshot(),before);assert.equal(getNextNodeId(),next);
  assert.equal(h.history.canUndo(),false);assert.equal(h.history.canRedo(),true);
  assert.deepEqual([...h.pending.keys()],pending);assert.equal(h.history.redo(before),before);
});
