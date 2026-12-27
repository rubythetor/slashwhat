import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachInlineEdit } from '../src/js/views/inline-edit.js';
import { fakeDocument } from './helpers/fake-dom.js';

// Drive the actual delegated editor while modeling the object replacement done by Undo.
function editor(t, validate = null) {
  const previous = globalThis.document;
  const document = globalThis.document = fakeDocument();
  t.after(() => { globalThis.document = previous; });
  const container = document.createElement('div');
  const original = { name: 'old' };
  let live = original, input, commits = 0, cancels = 0;
  const span = { dataset: { nodeId: '1' }, replaceWith: el => { input = el; } };
  attachInlineEdit(container, '.editable', () => live, node => node.name,
    'name', 'edit', '',
    (_id, patch) => { commits++; Object.assign(live, patch); }, () => { cancels++; }, { validate });
  container.listeners.get('click')({ target: { closest: () => span }, stopPropagation() {} });
  return { input, original, replace: node => { live = node; },
    counts: () => ({ commits, cancels }),
    key: key => input.listeners.get('keydown')({ key, preventDefault() {} }) };
}

test('inline edit commits against the live node after Undo replaces the tree', t => {
  const h = editor(t);
  const replacement = { name: 'restored' };
  h.replace(replacement);
  h.input.value = 'edited';
  h.key('Enter');
  assert.equal(replacement.name, 'edited');
  assert.equal(h.original.name, 'old');
});

test('Enter followed by blur commits an inline edit only once', t => {
  const h = editor(t);
  const blur = h.input.listeners.get('blur');
  h.key('Enter');
  blur();
  h.key('Enter');
  assert.equal(h.counts().commits, 1);
});

test('Escape and queued events cannot subsequently commit a cancelled edit', t => {
  const h = editor(t);
  const blur = h.input.listeners.get('blur');
  h.key('Escape');
  blur();
  h.key('Enter');
  assert.deepEqual(h.counts(), { commits: 0, cancels: 1 });
});

test('a removed node is not mutated by a pending edit', t => {
  const h = editor(t);
  h.replace(null);
  h.input.value = 'orphan';
  h.key('Enter');
  assert.equal(h.original.name, 'old');
  assert.equal(h.counts().commits, 0);
});

test('validation rejection keeps the draft editable until a valid retry', t => {
  const h = editor(t, value => value === 'good' ? '' : 'Invalid');
  h.input.value = 'bad';
  h.key('Enter');
  assert.equal(h.counts().commits, 0);
  assert.equal(h.input.value, 'bad');
  h.input.value = 'good';
  h.key('Enter');
  assert.equal(h.original.name, 'good');
  assert.equal(h.counts().commits, 1);
});

// Model native pointer ordering independently of layout; real Chrome covers the
// resulting rendered controls and the destination action in the browser suite.
import { uiDom } from './helpers/ui-dom.js';
for (const completion of ['click', 'contextmenu', 'pointerup', 'pointercancel']) {
  test(`outside ${completion} commits a pending edit once without swallowing the gesture`, t => {
    const dom = uiDom(t);
    const container = dom.element('div', {}, document.body);
    const span = dom.element('span', { className: 'editable', dataset: { nodeId: '1' } }, container);
    const destination = dom.element('button', {}, container);
    const node = { name: 'before' }; let commits = 0, observed;
    attachInlineEdit(container, '.editable', () => node, n => n.name,
      'name', 'edit', '',
      (_id, patch) => { commits++; Object.assign(node, patch); }, () => {});
    dom.fire('click', span);
    const input = container.querySelector('input'); input.value = 'after';
    dom.fire('pointerdown', destination);
    destination.focus(); dom.fire('blur', input);
    assert.equal(commits, 0);
    destination.addEventListener(completion, () => { observed = node.name; });
    dom.fire(completion, destination);
    if (completion === 'click' || completion === 'contextmenu') assert.equal(observed, 'after');
    dom.flush();
    assert.equal(node.name, 'after'); assert.equal(commits, 1);
    dom.fire('click', destination); dom.fire('blur', input); dom.flush();
    assert.equal(commits, 1);
  });
}
