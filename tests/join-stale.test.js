import { joinNode } from '../src/js/api/commands.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uiDom } from './helpers/ui-dom.js';
import { attachJoinHandlers } from '../src/js/views/table-events.js';
import { showMergeConflict } from '../src/js/views/merge-conflict.js';
import { buildTreeKeepingIds, splitNode } from '../src/js/core/splitter.js';
import { Subnet } from '../src/js/core/subnet.js';

// Undo or another mutation can replace metadata while a modal still shows old choices.
test('Join refuses stale conflict choices instead of deleting newer metadata', t => {
  const dom=uiDom(t), root=buildTreeKeepingIds(Subnet.parse('192.0.2.0/24'));
  splitNode(root); root.children[0].description='left'; root.children[1].description='right';
  const container=dom.element('div',{},document.body);
  const cell=dom.element('td',{className:'splitter-join-cell mergeable',dataset:{nodeId:String(root.id)}},container);
  attachJoinHandlers(container,()=>root,(_id,patch)=>joinNode(root, patch));
  cell.click();
  root.children[0].notes='new work';
  document.querySelector('.notes-save-btn').click();
  assert.ok(root.children, 'stale choices must not merge a changed tree');
  assert.equal(root.children[0].notes,'new work');
});

// Queued events and replacement dialogs must not revive a cancelled decision.
for (const action of ['cancel','replace','double-save']) {
  test(`merge modal settles once after ${action}`, t => {
    uiDom(t);let merges=0;
    showMergeConflict('a','b','','',()=>merges++);
    const save=document.querySelector('.notes-save-btn');
    if(action==='cancel') document.querySelector('.notes-cancel-btn').click();
    if(action==='replace') showMergeConflict('c','d','','',()=>{});
    save.click();save.click();
    assert.equal(merges,action==='double-save'?1:0);
    assert.equal(document.querySelectorAll('.merge-overlay').length,action==='replace'?1:0);
  });
}
