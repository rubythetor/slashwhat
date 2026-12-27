import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutosaveSession } from '../src/js/views/autosave-state.js';
import { autoSave } from '../src/js/views/config-io.js';
import { autoLoad } from './helpers/autosave.js';
import { Subnet } from '../src/js/core/subnet.js';
import { buildTreeKeepingIds } from '../src/js/core/splitter.js';

// Independent sessions share one storage boundary, as two real tabs do.
test('a stale tab preserves newer edits and its recovery copy on write and deletion', async () => {
  let current = 'baseline';
  const warnings = [];
  const options = { readCurrent: () => current, onConflict: () => warnings.push('stale'), locks: null };
  const a = createAutosaveSession(options);
  const b = createAutosaveSession(options);
  await a.persist(() => { current = 'accepted-A'; return true; });
  assert.equal(await b.persist(() => { current = 'stale-B'; }), false);
  assert.equal(await b.persist(() => { current = null; }), false);
  assert.equal(current, 'accepted-A');
  assert.equal(warnings.length, 1);
  assert.equal(b.check(), false);
  const reloaded = createAutosaveSession(options);
  assert.equal(await reloaded.persist(() => { current = 'reloaded-edit'; return true; }), true);
});

test('failed writes do not adopt an unrelated storage value as this tab baseline', async () => {
  let current = 'baseline';
  const session = createAutosaveSession({ readCurrent: () => current, locks: null });
  assert.equal(await session.persist(() => false), false);
  assert.equal(session.isProtected(),true);
  current = 'other-tab';
  assert.equal(await session.persist(() => { current = 'bad'; }), false);
  assert.equal(current, 'other-tab');
});

test('back-to-back competing writes recheck their shared baseline before replacing it', async () => {
  let current = null;
  const options = { readCurrent: () => current };
  const a = createAutosaveSession(options), b = createAutosaveSession(options);
  const results = await Promise.all([
    a.persist(() => { current = 'A'; return true; }),
    b.persist(() => { current = 'B'; return true; }),
  ]);
  assert.deepEqual(results, [true, false]);
  assert.equal(current, 'A');
});

test('storage failure leaves portable planning available and retries remain possible', async () => {
  let denied = true;
  let saved = false;
  const session = createAutosaveSession({ locks: null, readCurrent() { if (denied) throw Error('denied'); return null; } });
  assert.equal(await session.persist(() => { saved = true; return false; }), false);
  denied = false;
  assert.equal(await session.persist(() => true), true);
  assert.equal(saved, false, 'never invoke the writer while the baseline is unreadable');
});

test('storage recovery cannot silently adopt an unseen plan or rotate its backup', () => {
  let denied = true, conflicts = 0;
  const session = createAutosaveSession({
    readCurrent() {
      if (denied) throw Error('storage blocked');
      return 'unseen plan';
    },
    onConflict: () => conflicts++,
  });
  denied = false;
  const write = () => assert.fail('must preserve the current plan and backup');
  assert.equal(session.persist(write), false);
  assert.equal(session.persist(write), false);
  assert.equal(session.isProtected(), true);
  assert.equal(conflicts, 1);
});

test('persistence is synchronous even when browser locks are available, so unload cannot discard it', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: (_key, work) => Promise.resolve().then(work) } } });
  let current = 'baseline';
  try {
    const session = createAutosaveSession({ readCurrent: () => current });
    assert.equal(session.persist(() => { current = 'latest'; return true; }), true);
    assert.equal(current, 'latest');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  }
});

test('a failed hash write preserves the known own save and permits retry after storage recovers', () => {
  const previous = globalThis.localStorage;
  const values = new Map();
  let failHash = false, conflicts = 0;
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    removeItem: key => values.delete(key),
    setItem(key, value) { if (failHash && key.endsWith('-hash')) throw Error('quota'); values.set(key, value); },
  };
  try {
    const session = createAutosaveSession({ locks: null, onConflict: () => conflicts++ });
    const entries = [{ id: 0, tree: buildTreeKeepingIds(Subnet.parse('192.0.2.0/24')) }];
    const persist = () => session.persist(() => autoSave(entries, ['subnet', 'join'], ['subnet', 'join'], {}));
    assert.equal(persist(), true);
    failHash = true; entries[0].tree.notes = 'accepted despite failed hash';
    assert.equal(persist(), false);
    assert.equal(autoLoad().entries[0].tree.notes, 'accepted despite failed hash');
    failHash = false; entries[0].tree.notes = 'retry';
    assert.equal(persist(), true);
    assert.equal(conflicts, 0);
    assert.equal(autoLoad().entries[0].tree.notes, 'retry');
  } finally { globalThis.localStorage = previous; }
});

// Migration pause also blocks unload, and resumption cannot erase a stale-tab conflict.
test('pause preserves storage and resume rechecks the captured baseline', () => {
  let current='original', writes=0;
  const session=createAutosaveSession({readCurrent:()=>current});
  assert.equal(session.isProtected(),false);
  assert.equal(session.pause(),'original');
  assert.equal(session.isProtected(),true);
  assert.equal(session.persist(()=>{writes++;return true;}),false);
  assert.equal(session.resume('original'),true);
  assert.equal(session.isProtected(),false);
  session.pause();current='newer';
  assert.equal(session.resume('original'),false);
  current='original';assert.equal(session.resume('original'),false);
  assert.equal(writes,0);
});
