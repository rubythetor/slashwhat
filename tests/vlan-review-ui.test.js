import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDocument } from './helpers/fake-dom.js';
import { showVlanMigrationReview, dismissVlanMigrationReview,
  showVlanRecovery, clearVlanRecovery } from '../src/js/views/vlan-migration.js';

// Keep dialog and download boundaries explicit without bypassing review decisions.
function setup(t) {
  const previous = { document: globalThis.document, URL: globalThis.URL, setTimeout: globalThis.setTimeout };
  const document = globalThis.document = fakeDocument();
  const create = document.createElement.bind(document);
  const links = [], blobs = [], timers = [], revoked = [];
  document.createElement = tag => {
    const el = create(tag);
    if (tag === 'dialog') { el.close = () => { el.open = false; }; el.showModal = () => { el.open = true; }; }
    if (tag === 'a') links.push(el);
    return el;
  };
  document.getElementById = id => document.body.children.find(el => el.id === id) ?? null;
  globalThis.URL = { createObjectURL: blob => { blobs.push(blob); return 'blob:test'; }, revokeObjectURL: url => revoked.push(url) };
  globalThis.setTimeout = fn => timers.push(fn);
  const trigger = document.createElement('button'); trigger.focus();
  t.after(() => { dismissVlanMigrationReview(); clearVlanRecovery(); Object.assign(globalThis, previous); });
  return { document, trigger, blobs, links, timers, revoked,
    dialog: () => document.body.children.find(el => el.tagName === 'DIALOG') };
}

const change = { sectionId: '', sectionIndex: 0, subnet: '192.0.2.0/24',
  legacyFormula: '1+-2', formula: '1+-2', old: { value: 3, status: 'valid' },
  next: { value: null, status: 'error' }, reason: 'Malformed expression' };

// Locate controls by their user-visible labels, not their creation order.
function click(parent, label) {
  parent.querySelectorAll('button').find(button => button.textContent === label).click();
}

test('review shows imported formulas as text and makes Cancel the initial choice', t => {
  const h = setup(t);
  const malicious = '<img src=x onerror=alert(1)>';
  showVlanMigrationReview({ changes: [{ ...change, formula: malicious }], originalSource: '{}',
    onAccept() {}, onCancel() {}, replacing: false });
  const dialog = h.dialog();
  assert.equal(dialog.open, true);
  assert.equal(h.document.activeElement.textContent, 'Cancel');
  const cells = dialog.querySelectorAll('td');
  assert.equal(cells[0].textContent, '1');
  assert.ok(cells.some(cell => cell.textContent.includes(malicious)));
  assert.equal(dialog.querySelectorAll('img').length, 0);
  assert.match(dialog.querySelector('p').textContent, /Autosave is paused/);
});

test('acceptance settles once and restores focus before its callback runs', t => {
  const h = setup(t);
  let accepted = 0;
  showVlanMigrationReview({ changes: [change], originalSource: '{}',
    onAccept() { accepted++; assert.equal(h.document.activeElement, h.trigger); },
    onCancel: () => assert.fail('unexpected cancel'), replacing: false });
  const dialog = h.dialog();
  click(dialog, 'Accept corrected plan');
  click(dialog, 'Accept corrected plan');
  assert.equal(accepted, 1);
  assert.equal(dialog.isConnected, false);
});

test('Escape cancels without applying the imported plan', t => {
  const h = setup(t);
  let cancelled = 0, prevented = false;
  showVlanMigrationReview({ changes: [change], originalSource: '{}', replacing: false,
    onAccept: () => assert.fail('unexpected acceptance'), onCancel: () => cancelled++ });
  h.dialog().listeners.get('cancel')({ preventDefault() { prevented = true; } });
  assert.equal(cancelled, 1);
  assert.equal(prevented, true);
  assert.equal(h.dialog(), undefined);
});

test('replacement review offers Save current without accepting or dismissing', t => {
  const h = setup(t);
  let saved = 0;
  showVlanMigrationReview({ changes: [change, { ...change, sectionId: '42' }], originalSource: '{}', replacing: true,
    onAccept: () => assert.fail('unexpected acceptance'), onCancel() {}, saveCurrent: () => saved++ });
  const dialog = h.dialog();
  assert.match(dialog.querySelector('p').textContent, /2 assignments.*replaces your current plan/);
  click(dialog, 'Save current');
  assert.equal(saved, 1);
  assert.equal(dialog.open, true);
});

test('events from a superseded review cannot accept its plan or orphan the current dialog', t => {
  const h = setup(t);
  let accepted = 0;
  const args = { changes: [change], originalSource: '{}', replacing: false, onAccept: () => accepted++, onCancel() {} };
  showVlanMigrationReview(args);
  const stale = h.dialog();
  showVlanMigrationReview(args);
  const current = h.dialog();
  click(stale, 'Accept corrected plan');
  assert.equal(accepted, 0);
  dismissVlanMigrationReview();
  assert.equal(current.isConnected, false);
});

test('original downloads preserve bytes and do not settle the review', async t => {
  const h = setup(t);
  const source = '\uFEFF { "original": true }\r\n';
  showVlanMigrationReview({ changes: [change], originalSource: source, replacing: false,
    onAccept: () => assert.fail('unexpected acceptance'), onCancel() {} });
  click(h.dialog(), 'Download original');
  assert.deepEqual(new Uint8Array(await h.blobs[0].arrayBuffer()), new TextEncoder().encode(source));
  assert.equal(h.links[0].download, 'slashwhat-original.json');
  assert.equal(h.dialog().open, true);
  h.timers.forEach(fn => fn());
  assert.deepEqual(h.revoked, ['blob:test']);
});

test('recovery retains multiple original files and replaces its previous panel', t => {
  const h = setup(t);
  let reviewed = 0, saved = 0;
  const first = new Blob(['first']), second = new Blob(['second']);
  const args = { source: first, otherSources: [second], review: () => reviewed++, saveCurrent: () => saved++ };
  showVlanRecovery(args);
  const old = h.document.getElementById('vlan-recovery');
  showVlanRecovery(args);
  assert.equal(old.isConnected, false);
  const panel = h.document.getElementById('vlan-recovery');
  click(panel, 'Review original'); click(panel, 'Save current');
  click(panel, 'Download original'); click(panel, 'Download retained original 2');
  assert.equal(reviewed, 1); assert.equal(saved, 1);
  assert.deepEqual(h.blobs, [first, second]);
  clearVlanRecovery();
  assert.equal(h.document.getElementById('vlan-recovery'), null);
});
