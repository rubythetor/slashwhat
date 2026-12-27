import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLayoutState } from '../src/js/views/layout-state.js';
import { setSimpleMode, initSimpleMode, saveAdvancedState, loadAdvancedState } from '../src/js/ui/simple-mode.js';

// Isolate persistence while exercising the actual layout/mode modules together.
function setup() {
  const storage = new Map();
  globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  globalThis.document = { documentElement: { setAttribute() {} }, getElementById() { return null; } };
  setSimpleMode(false);
  return storage;
}

test('legacy Simple configs do not replace the stored Advanced layout', () => {
  setup();
  saveAdvancedState({ visibleCols: ['subnet', 'vlan', 'join'], cellPad: 9 });
  const layout = createLayoutState();
  layout.setMode(true);
  layout.restore({ colOrder: ['subnet', 'name', 'ips', 'join'], visibleCols: ['subnet', 'name', 'ips', 'join'] });
  layout.setMode(false);
  assert.equal(layout.visibleCols.has('vlan'), true);
  assert.equal(layout.cellPad.value, 9);
});

test('a legacy Advanced file can replace Advanced preferences while Simple remains active', () => {
  setup();
  const layout = createLayoutState();
  layout.setMode(true);
  layout.restore({ visibleCols: ['subnet', 'notes', 'join'] });
  assert.equal(layout.visibleCols.has('notes'), false);
  layout.setMode(false);
  assert.equal(layout.visibleCols.has('notes'), true);
});

test('storage getter failures cannot stop mode initialization or in-memory Advanced restoration', () => {
  setup();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  try {
    assert.doesNotThrow(() => initSimpleMode(() => {}));
    assert.equal(loadAdvancedState(), null);
    const layout = createLayoutState();
    layout.cellPad.value = 11;
    layout.visibleCols.add('vlan');
    layout.setMode(true);
    layout.setMode(false);
    assert.equal(layout.cellPad.value, 11);
    assert.equal(layout.visibleCols.has('vlan'), true);
  } finally { Object.defineProperty(globalThis, 'localStorage', descriptor); }
});

test('invalid imported layout values normalize and reset clears both modes', () => {
  setup();
  const layout = createLayoutState();
  layout.restore({ layout: { visibleCols: ['unknown'], cellPad: -5, rowFontSize: 'huge', hdrFontSize: 500 } });
  assert.ok(layout.visibleCols.size > 0);
  assert.equal(layout.cellPad.value, 3);
  layout.setMode(true);
  layout.reset();
  assert.equal(layout.cellPad.value, 0);
  layout.setMode(false);
  assert.equal(layout.cellPad.value, 3);
  layout.setMode(false);
});
