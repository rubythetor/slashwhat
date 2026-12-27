import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDocument } from './helpers/fake-dom.js';
import { anchorAndShow, closeHeaderMenu, showRangeStyleMenu, showNumberFormatMenu,
  showNotesFormatMenu, showNameFormatMenu, showNameConvertMenu } from '../src/js/views/header-menus.js';

// Track capture separately because row controls deliberately stop click bubbling.
function setup(t) {
  const previous = { document: globalThis.document, window: globalThis.window,
    requestAnimationFrame: globalThis.requestAnimationFrame };
  const document = globalThis.document = fakeDocument();
  const capture = new Map();
  const add = document.addEventListener.bind(document), remove = document.removeEventListener.bind(document);
  document.addEventListener = (type, fn, capturing) => capturing === true ? capture.set(type, fn) : add(type, fn);
  document.removeEventListener = (type, fn, capturing) => capturing === true ? capture.delete(type) : remove(type, fn);
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  globalThis.requestAnimationFrame = fn => fn();
  const trigger = document.createElement('button');
  t.after(() => { closeHeaderMenu(); Object.assign(globalThis, previous); });
  return { document, trigger, capture,
    options: () => document.body.children[0].querySelectorAll('button') };
}

test('an outside click closes the menu even when the clicked control stops bubbling', t => {
  const h = setup(t);
  const menu = h.document.createElement('div');
  anchorAndShow(menu, h.trigger);
  const target = h.document.createElement('button');
  h.capture.get('click')?.({ target });
  // The target's stopPropagation prevents document bubble listeners from running.
  assert.equal(menu.isConnected, false);
  assert.equal(h.trigger.getAttribute('aria-expanded'), 'false');
});

test('capture dismissal leaves inside options available for their click handlers', t => {
  const h = setup(t);
  let chosen;
  showNumberFormatMenu(h.trigger, 'hosts', 'locale', value => { chosen = value; });
  const option = h.options()[3];
  h.capture.get('click')?.({ target: option });
  option.click();
  assert.equal(chosen, 'raw');
  assert.equal(h.document.body.children.length, 0);
});

// Select each independent option against non-default settings to catch accidental resets.
for (const [index, expected] of [[2, { style: 'full', sep: ' to ' }], [5, { style: 'dots', sep: '-' }]]) {
  test(`range option ${index} preserves the other format setting`, t => {
    const h = setup(t);
    let chosen;
    showRangeStyleMenu(h.trigger, 'range', { style: 'dots', sep: ' to ' }, value => { chosen = value; });
    h.options()[index].click();
    assert.deepEqual(chosen, expected);
    assert.equal(h.document.body.children.length, 0);
  });
}

for (const [index, expected] of [[3, { lines: 'all', fontSize: 'small' }], [6, { lines: '2', fontSize: 'smallest' }]]) {
  test(`notes option ${index} preserves the other preview setting`, t => {
    const h = setup(t);
    let chosen;
    showNotesFormatMenu(h.trigger, { lines: '2', fontSize: 'small' }, value => { chosen = value; });
    h.options()[index].click();
    assert.deepEqual(chosen, expected);
  });
}

test('switching to automatic names asks for conversion before changing the mode', t => {
  const h = setup(t);
  let changed = 0, anchor;
  showNameFormatMenu(h.trigger, { mode: 'manual' }, () => changed++, value => { anchor = value; });
  h.options()[1].click();
  assert.equal(changed, 0);
  assert.equal(anchor, h.trigger);
  assert.equal(h.document.body.children.length, 0);
});

test('selecting manual names updates the mode without conversion', t => {
  const h = setup(t);
  let chosen;
  showNameFormatMenu(h.trigger, { mode: 'automatic' }, value => { chosen = value; }, () => assert.fail('unexpected conversion'));
  h.options()[0].click();
  assert.deepEqual(chosen, { mode: 'manual' });
});

for (const index of [0, 1, 2]) {
  test(`name conversion choice ${index} calls only its own outcome`, t => {
    const h = setup(t);
    const counts = [0, 0, 0];
    showNameConvertMenu(h.trigger, ...counts.map((_, i) => () => counts[i]++));
    h.options()[index].click();
    assert.deepEqual(counts, [0, 1, 2].map(i => Number(i === index)));
    assert.equal(h.document.body.children.length, 0);
  });
}

// Full table renders use this identity to restore focus from transient settings editors.
test('text fields inherit the settings trigger focus key just like buttons', t => {
  const h=setup(t), menu=h.document.createElement('div');
  h.trigger.setAttribute('data-focus-key','column-settings-vlan');
  const input=h.document.createElement('input');menu.appendChild(input);
  anchorAndShow(menu,h.trigger);
  assert.equal(input.getAttribute('data-focus-key'),'column-settings-vlan');
});
