import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadConfig } from '../src/js/views/config-io.js';
import { fakeDocument } from './helpers/fake-dom.js';

// Only the OS picker and FileReader are mocked; parsing and validation stay real.
function picker(t) {
  const previous = { document: globalThis.document, window: globalThis.window, FileReader: globalThis.FileReader };
  const document = globalThis.document = fakeDocument();
  globalThis.window = new EventTarget();
  const readers = [];
  globalThis.FileReader = class {
    constructor() { readers.push(this); }
    readAsText(file) { this.file = file; }
  };
  t.after(() => Object.assign(globalThis, previous));
  const restored = [];
  loadConfig((json, source) => restored.push({ json, source }));
  const input = document.body.children[0];
  Object.defineProperty(input, 'parentNode', { get: () => input.isConnected ? document.body : null });
  return { input, readers, restored };
}

test('returning focus from the picker preserves it until selection arrives', t => {
  const h = picker(t);
  window.dispatchEvent(new Event('focus'));
  assert.equal(h.input.isConnected, true);
  const file = { size: 10 };
  h.input.files = [file];
  h.input.listeners.get('change')();
  assert.equal(h.input.isConnected, false);
  const json = readFileSync(new URL('../src/example.json', import.meta.url), 'utf8');
  h.readers[0].result = '\uFEFF' + json;
  h.readers[0].onload();
  assert.equal(h.restored.length, 1);
  assert.equal(h.restored[0].source, file);
});

test('cancelling a picker removes the hidden input without reading a file', t => {
  const h = picker(t);
  h.input.listeners.get('cancel')?.();
  assert.equal(h.input.isConnected, false);
  assert.equal(h.readers.length, 0);
});

test('an oversized file is rejected before FileReader allocates its content', t => {
  const h = picker(t);
  h.input.files = [{ size: 8 * 1024 * 1024 + 1 }];
  h.input.listeners.get('change')();
  assert.equal(h.input.isConnected, false);
  assert.equal(h.readers.length, 0);
  assert.equal(h.restored.length, 0);
});

test('invalid JSON and read errors never replace the current plan', t => {
  const h = picker(t);
  h.input.files = [{ size: 4 }];
  h.input.listeners.get('change')();
  h.readers[0].result = '{bad';
  h.readers[0].onload();
  h.readers[0].onerror();
  assert.equal(h.restored.length, 0);
});
