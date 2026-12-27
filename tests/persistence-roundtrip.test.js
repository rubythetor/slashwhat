import { it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Subnet } from '../src/js/core/subnet.js';
import { buildTreeKeepingIds, getLeaves, splitNode } from '../src/js/core/splitter.js';
import { serializeForest, deserializeConfig } from '../src/js/core/config.js';
import { validateConfig } from '../src/js/core/config-validate.js';
import { autoSave, saveConfig, loadConfig } from '../src/js/views/config-io.js';
import { autoLoad } from './helpers/autosave.js';

const columns = ['subnet', 'name', 'notes', 'join'];
const storage = new Map();
let download;
let picker;

// Exercise actual file and storage entrypoints without a browser's file picker.
beforeEach(() => {
  storage.clear();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  globalThis.document = {
    body: { appendChild() {} },
    createElement: tag => {
      const element = { style: {}, files: [], listeners: {}, click() {}, remove() {},
        addEventListener(type, fn) { this.listeners[type] = fn; } };
      if (tag === 'input') picker = element;
      return element;
    },
  };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  URL.createObjectURL = blob => { download = blob; return 'blob:test'; };
  URL.revokeObjectURL = () => {};
  globalThis.FileReader = class {
    async readAsText(file) { this.result = await file.text(); this.onload(); }
  };
});

// Build a plan solely with the same binary splitting operation exposed by the UI.
function entriesAtDepth(depth) {
  const tree = buildTreeKeepingIds(Subnet.parse('10.0.0.0/16'));
  for (let level = 0; level < depth; level++) getLeaves(tree).forEach(splitNode);
  return [{ id: 0, tree, collapsed: false }];
}

it('restores an autosaved /16 split into 256 /24 subnets', () => {
  const entries = entriesAtDepth(8);
  autoSave(entries, columns, columns, {});
  const restored = autoLoad();
  assert.ok(restored, 'a valid 511-node autosave must restore');
  assert.equal(getLeaves(restored.entries[0].tree).length, 256);
});

it('reopens its own JSON download above the former 100 KiB limit', async () => {
  const entries = entriesAtDepth(6);
  getLeaves(entries[0].tree).forEach(leaf => { leaf.notes = 'n'.repeat(1600); });
  saveConfig(entries, columns, columns, {});
  assert.ok(download.size > 102400);
  let loaded = null;
  loadConfig(json => { loaded = deserializeConfig(json); });
  picker.files = [download];
  picker.listeners.change();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(loaded, 'Save output must be accepted by Load');
  assert.equal(getLeaves(loaded.entries[0].tree)[63].notes, 'n'.repeat(1600));
});

it('preserves accepted Unicode text through serialization and deserialization', () => {
  const entries = entriesAtDepth(0);
  const text = 'Network 🛰️\n'.repeat(500);
  entries[0].tree.notes = text;
  entries[0].tree.description = 'd'.repeat(250);
  entries[0].name = 'name'.repeat(100);
  const config = serializeForest(entries, columns, columns, {});
  assert.equal(validateConfig(config), null);
  const restored = deserializeConfig(config).entries[0];
  assert.equal(restored.tree.notes, text);
  assert.equal(restored.tree.description, 'd'.repeat(250));
  assert.equal(restored.name, 'name'.repeat(100));
});

it('retains a valid autosave if a later save exceeds the shared capacity', () => {
  const entries = entriesAtDepth(0);
  autoSave(entries, columns, columns, {});
  const previous = storage.get('slashwhat-autosave');
  entries[0].tree.notes = 'x'.repeat(8 * 1024 * 1024);
  autoSave(entries, columns, columns, {});
  assert.equal(storage.get('slashwhat-autosave'), previous);
});

it('recovers the previous autosave when current data is invalid without deleting it', () => {
  const entries = entriesAtDepth(0);
  autoSave(entries, columns, columns, {});
  entries[0].tree.notes = 'second save';
  autoSave(entries, columns, columns, {});
  storage.set('slashwhat-autosave', '{broken');
  const restored = autoLoad();
  assert.ok(restored);
  assert.equal(restored.entries[0].tree.notes, '');
  assert.equal(storage.get('slashwhat-autosave'), '{broken');
});

it('can replace malformed legacy autosave data without sacrificing the recovery copy', () => {
  const entries = entriesAtDepth(0);
  autoSave(entries, columns, columns, {});
  const backup = storage.get('slashwhat-autosave');
  storage.set('slashwhat-autosave-prev', backup);
  storage.set('slashwhat-autosave', '{broken');
  storage.delete('slashwhat-autosave-hash');
  entries[0].tree.notes = 'new work';
  autoSave(entries, columns, columns, {});
  assert.equal(autoLoad().entries[0].tree.notes, 'new work');
  assert.equal(storage.get('slashwhat-autosave-prev'), backup);
});

// A backup can fit before growth while preventing the larger current plan from fitting.
it('saves a growing plan when only the new plan fits within the storage quota', () => {
  const entries = entriesAtDepth(0);
  entries[0].tree.notes = 'a'.repeat(2000);
  assert.equal(autoSave(entries, columns, columns, {}).saved, true);
  const original = storage.get('slashwhat-autosave');
  const limit = original.length * 2 + 200;
  localStorage.setItem = (key, value) => {
    const used = [...storage].reduce((sum, [k, v]) => sum + (k === key ? 0 : v.length), 0);
    if (used + value.length > limit) throw new DOMException('Storage full', 'QuotaExceededError');
    storage.set(key, value);
  };
  entries[0].tree.notes += 'b'.repeat(1000);
  assert.equal(autoSave(entries, columns, columns, {}).saved, true);
  assert.equal(autoLoad().entries[0].tree.notes, 'a'.repeat(2000) + 'b'.repeat(1000));
});

// Deleting the final section must protect the latest plan, not just its older backup.
it('backs up the latest plan before clearing the final section without restoring it on reload', () => {
  const entries = entriesAtDepth(0);
  autoSave(entries, columns, columns, {});
  entries[0].tree.notes = 'latest accepted edit';
  autoSave(entries, columns, columns, {});
  const latest = storage.get('slashwhat-autosave');
  assert.equal(autoSave([], columns, columns, {}).saved, true);
  assert.equal(storage.get('slashwhat-autosave-prev'), latest);
  assert.equal(autoLoad(), null);
});

// A failed quota retry must leave a reloadable plan and restore its recovery copy.
it('retains current and recovery data when the new plan cannot fit even without a backup', () => {
  const entries = entriesAtDepth(0);
  autoSave(entries, columns, columns, {});
  const original = storage.get('slashwhat-autosave');
  const limit = original.length * 2 + 200;
  localStorage.setItem = (key, value) => {
    const used = [...storage].reduce((sum, [k, v]) => sum + (k === key ? 0 : v.length), 0);
    if (used + value.length > limit) throw new DOMException('Storage full', 'QuotaExceededError');
    storage.set(key, value);
  };
  entries[0].tree.notes = 'x'.repeat(limit);
  assert.equal(autoSave(entries, columns, columns, {}), false);
  assert.equal(storage.get('slashwhat-autosave'), original);
  assert.equal(storage.get('slashwhat-autosave-prev'), original);
  assert.equal(autoLoad().entries[0].tree.notes, '');
});

// Permission errors cannot be repaired by discarding the only good recovery copy.
it('keeps the independent recovery copy when a replacement write is denied', () => {
  const entries = entriesAtDepth(0);
  autoSave(entries, columns, columns, {});
  const original = storage.get('slashwhat-autosave');
  storage.set('slashwhat-autosave-prev', original);
  storage.set('slashwhat-autosave', '{broken');
  localStorage.setItem = () => { throw new DOMException('Blocked', 'SecurityError'); };
  entries[0].tree.notes = 'unsaved edit';
  assert.equal(autoSave(entries, columns, columns, {}), false);
  assert.equal(storage.get('slashwhat-autosave'), '{broken');
  assert.equal(storage.get('slashwhat-autosave-prev'), original);
  assert.equal(autoLoad().entries[0].tree.notes, '');
});
