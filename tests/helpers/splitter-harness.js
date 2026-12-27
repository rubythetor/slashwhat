import { readFile } from 'node:fs/promises';

// The browser is the external boundary. Keep the real orchestrator, domain,
// renderer, persistence and history; expose its private action entrypoints only
// in this test-loaded copy instead of adding test methods to production code.
export async function splitterHarness() {
  const storage = new Map([['slashwhat-hero-seen', 'true']]);
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  const table = { innerHTML: '', setAttribute() {}, addEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; } };
  const attrs = new Map();
  const listeners = new Map();
  globalThis.document = {
    documentElement: { setAttribute: (key, value) => attrs.set(key, value),
      getAttribute: key => attrs.get(key), style: { setProperty() {} } },
    getElementById: id => id === 'splitter-table-container' ? table : null,
    querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    },
    dispatchEvent(event) { listeners.get(event.type)?.forEach(fn => fn(event)); },
  };
  globalThis.window = { addEventListener() {} };
  const path = new URL('../../src/js/views/splitter-view.js', import.meta.url);
  let source = await readFile(path, 'utf8');
  source = source.replace(/from '([^']+)'/g, (_, name) => `from '${new URL(name, path).href}'`);
  source += '\nexport { applyModeChange, applyState, performUndo, performRedo, buildWireContext, persistCurrentState };';
  const view = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  view.initSplitterView();
  return { view, table, storage };
}
