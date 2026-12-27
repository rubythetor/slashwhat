import { it } from 'node:test';
import assert from 'node:assert/strict';
import { splitterHarness } from './helpers/splitter-harness.js';
import { Subnet } from '../src/js/core/subnet.js';
import { getEntries } from '../src/js/core/forest.js';
import { autoLoad } from './helpers/autosave.js';
import { setTheme } from '../src/js/ui/theme.js';
import { DEFAULT_COLOR_CONFIG } from '../src/js/core/color-themes.js';
import { getLeaves } from '../src/js/core/splitter.js';

it('preserves layout, long text and valid state across real app history/restoration actions', async () => {
  const { view, table } = await splitterHarness();
  let ctx = view.buildWireContext();
  ctx.onSubnetSubmit(Subnet.parse('192.0.2.0/24'));
  ctx.commitFull(() => { ctx.visibleCols.add('vlan'); ctx.cellPad.value = 7; });
  view.applyModeChange(true);
  view.persistCurrentState();
  view.applyState(autoLoad());
  view.applyModeChange(false);
  ctx = view.buildWireContext();
  assert.equal(ctx.visibleCols.has('vlan'), true, 'reload must preserve Advanced columns');
  assert.equal(ctx.cellPad.value, 7);

  view.applyModeChange(true);
  view.applyModeChange(false);
  view.performUndo();
  view.applyModeChange(false);
  assert.equal(view.buildWireContext().visibleCols.has('vlan'), true, 'undo must preserve Advanced layout');

  ctx = view.buildWireContext();
  const notes = '🛰️'.repeat(1500);
  ctx.api.editNode({ nodeId: getEntries()[0].tree.id, notes });
  ctx.commitFull(() => ctx.setShowTooltips(true));
  view.performUndo();
  assert.equal(getEntries()[0].tree.notes, notes);
  view.performRedo();
  assert.equal(getEntries()[0].tree.notes, notes);

  ctx = view.buildWireContext();
  const rejected = ctx.api.editNode({ nodeId: getEntries()[0].tree.id, notes: 'x'.repeat(8 * 1024 * 1024) });
  assert.equal(rejected.success, false);
  assert.equal(getEntries()[0].tree.notes, notes);
  view.persistCurrentState();
  assert.equal(autoLoad().entries[0].tree.notes, notes);

  ctx = view.buildWireContext();
  ctx.commitFull(() => ctx.setColorConfig({ ...DEFAULT_COLOR_CONFIG, mode: 'zebra' }));
  const lightHtml = table.innerHTML;
  setTheme('dark');
  assert.notEqual(table.innerHTML, lightHtml, 'theme notification refreshes row backgrounds immediately');

  // Buttons and menu choices identify the replacement that should receive focus after rendering.
  const oldButton = { getAttribute: key => key === 'data-focus-key' ? 'padding-up' : null };
  const replacement = { getAttribute: oldButton.getAttribute, focus() { document.activeElement = this; } };
  table.querySelectorAll = () => [replacement];
  document.activeElement = oldButton;
  ctx.commitFull(() => { ctx.cellPad.value = 8; });
  assert.equal(document.activeElement, replacement, 'keyboard focus follows the rendered control');

  const restore = { getAttribute: key => key === 'data-focus-key' ? 'column-restore-vlan' : null,
    focus() { document.activeElement = this; } };
  table.querySelectorAll = () => [restore];
  document.activeElement = { getAttribute: key => key === 'data-focus-key' ? 'column-hide-vlan' : null };
  ctx.commitFull(() => ctx.visibleCols.delete('vlan'));
  assert.equal(document.activeElement, restore, 'hiding a column moves focus to its restore button');

  document.activeElement = null;
  const add = { action: 'add', cidr: '10.0.0.0/16' };
  const { nodeId } = ctx.api.preview(add);
  const full = ctx.api.batch([
    { action: 'remove', forestId: getEntries()[0].id }, add, { action: 'split', nodeId, prefix: 27 },
  ]);
  assert.equal(full.success, true);
  const overflow = ctx.api.split({ nodeId: getLeaves(getEntries()[0].tree)[0].id });
  assert.equal(overflow.success, false, 'splitting beyond 4,095 nodes must reject the transaction');
  assert.equal(getLeaves(getEntries()[0].tree).length, 2048);
  view.performUndo();
  assert.equal(getEntries()[0].tree.notes, notes, 'rejected splits do not enter undo history');
});
