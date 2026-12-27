import { editSection } from '../src/js/api/commands.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showVlanMenu } from '../src/js/views/vlan-menu.js';
import { closeHeaderMenu } from '../src/js/views/header-menus.js';
import { attachHeaderVlanEditHandlers } from '../src/js/views/header-edit.js';
import { fakeDocument } from './helpers/fake-dom.js';
import { uiDom } from './helpers/ui-dom.js';
import { computeTreeVlanValues } from '../src/js/views/table-view-model.js';
import { Subnet } from '../src/js/core/subnet.js';

test('leaving a section VLAN untouched keeps it linked to future global changes', t => {
  const h = uiDom(t);
  const container = h.element('div', {}, document.body);
  const entry = { vlanTemplate: '' };
  const span = h.element('span', { className: 'header-vlan-text', dataset: { forestId: '1' } }, container);
  attachHeaderVlanEditHandlers(container, () => entry, () => '100', (_, patch) => editSection(entry, patch), () => {});
  span.click();
  h.fire('blur', container.querySelector('input'));
  assert.equal(entry.vlanTemplate, '');
  const leaves = [{ subnet: Subnet.parse('192.0.2.0/24') }];
  assert.equal(computeTreeVlanValues(entry, leaves, { template: '200' }, true)[0].value, 200);
});

// The real global handler must use the draft, not a callback's old committed template.
test('global VLAN rejects invalid Enter and Apply all uses the current valid draft', () => {
  const previous = { document: globalThis.document, window: globalThis.window, requestAnimationFrame: globalThis.requestAnimationFrame };
  const document = globalThis.document = fakeDocument();
  globalThis.window = { innerHeight: 757, innerWidth: 1180, addEventListener() {}, removeEventListener() {} };
  globalThis.requestAnimationFrame = fn => fn();
  try {
    let applied, changed;
    const trigger = document.createElement('button');
    showVlanMenu(trigger, { template: '{o4}+{mask}' }, value => { applied = value; }, value => { changed = value; });
    const menu = document.body.children[0];
    const input = menu.querySelector('input');
    input.value = '100 + $3';
    input.listeners.get('keydown')({ key: 'Enter', stopPropagation() {}, preventDefault() {} });
    assert.equal(changed, undefined, 'malformed Enter must not commit');
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.ok(input.getAttribute('aria-describedby'));
    const apply = menu.children.find(el => el.className.includes('vlan-apply-all'));
    assert.equal(apply.tagName, 'BUTTON');
    apply.click();
    assert.equal(applied, undefined);
    input.value = '100+{o3}';
    apply.click();
    assert.deepEqual(applied, { template: '100+{o3}', presetName: '' });
  } finally { closeHeaderMenu(); Object.assign(globalThis, previous); }
});

test('section VLAN rejects invalid blur but commits valid range-error formulas', () => {
  const previous = globalThis.document;
  const document = globalThis.document = fakeDocument();
  try {
    const entry = { vlanTemplate: '100+{o3}' };
    const container = document.createElement('div');
    let input, commits = 0;
    const span = { dataset: { forestId: '1' }, replaceWith(el) { input = el; } };
    attachHeaderVlanEditHandlers(container, () => entry, () => '', (_id, patch) => { commits++; editSection(entry, patch); }, () => {});
    container.listeners.get('click')({ target: { closest: () => span }, stopPropagation() {} });
    input.value = '100 + $3';
    input.listeners.get('blur')();
    assert.equal(entry.vlanTemplate, '100+{o3}');
    assert.equal(commits, 0);
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    input.value = '4095';
    input.listeners.get('blur')();
    assert.equal(entry.vlanTemplate, '4095');
    assert.equal(commits, 1);
  } finally { globalThis.document = previous; }
});

// Clearing with spaces has the same inheritance contract as clearing with Backspace.
test('section VLAN trims whitespace on commit', () => {
  const previous = globalThis.document;
  const document = globalThis.document = fakeDocument();
  try {
    const entry = { vlanTemplate: '105' };
    const container = document.createElement('div');
    let input;
    const span = { dataset: { forestId: '1' }, replaceWith(el) { input = el; } };
    attachHeaderVlanEditHandlers(container, () => entry, () => '105', (_id, patch) => editSection(entry, patch), () => {});
    container.listeners.get('click')({ target: { closest: () => span }, stopPropagation() {} });
    input.value = '   ';
    input.listeners.get('blur')();
    assert.equal(entry.vlanTemplate, '');
  } finally { globalThis.document = previous; }
});
