import { editSection } from '../src/js/api/commands.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachInputRowHandlers } from '../src/js/views/table-events.js';
import { attachHeaderSectionIdEditHandlers } from '../src/js/views/header-edit.js';
import { fakeDocument } from './helpers/fake-dom.js';

test('rejected additions preserve typed subnet and metadata; successful additions clear them', () => {
  const listeners = new Map();
  let accepted = false;
  globalThis.document = fakeDocument();
  const fields = ['192.0.2.0/24', '42', 'Example'].map(value => {
    const input = document.createElement('input'); input.value = value; return input;
  });
  const selectors = ['.forest-input', '.forest-input-sid', '.forest-input-name'];
  const row = { querySelector: selector => fields[selectors.indexOf(selector)] };
  const input = fields[0];
  input.closest = () => row;
  input.matches = () => true;
  const container = { addEventListener: (type, handler) => listeners.set(type, handler), querySelector: row.querySelector };
  attachInputRowHandlers(container, () => accepted);
  const event = { key: 'Enter', target: input, preventDefault() {} };
  listeners.get('keydown')(event);
  assert.deepEqual(fields.map(field => field.value), ['192.0.2.0/24', '42', 'Example']);
  accepted = true;
  listeners.get('keydown')(event);
  assert.deepEqual(fields.map(field => field.value), ['', '', '']);
});

import { uiDom } from './helpers/ui-dom.js';

test('Add preserves invalid section IDs for correction without changing the subnet draft', t => {
  const h = uiDom(t);
  const row = h.element('tr', { className: 'forest-input-row' }, document.body);
  const subnet = h.element('input', { className: 'forest-input', value: '192.0.2.0/24' }, row);
  const sid = h.element('input', { className: 'forest-input-sid' }, row);
  const submitted = [];
  attachInputRowHandlers(document.body, (_, id) => submitted.push(id));
  for (const value of ['1e3', '-5', '12.5', 'Site-42']) {
    sid.value = value;
    h.fire('keydown', subnet, { key: 'Enter' });
    assert.deepEqual(submitted, []);
    assert.equal(sid.value, value);
    assert.equal(subnet.value, '192.0.2.0/24');
    assert.equal(sid.getAttribute('aria-invalid'), 'true');
  }
  sid.value = '007';
  h.fire('keydown', sid, { key: 'Enter' });
  assert.deepEqual(submitted, ['007']);
});

test('section ID editor rejects invalid blur and Enter, then permits clearing', t => {
  const h = uiDom(t);
  const entry = { sectionId: '42' };
  const span = h.element('span', { className: 'header-sid-text', dataset: { forestId: '1' } }, document.body);
  attachHeaderSectionIdEditHandlers(document.body, () => entry, (_, patch) => editSection(entry, patch), () => {});
  span.click();
  const input = document.querySelector('input');
  input.value = '1e3';
  h.fire('blur', input);
  h.fire('keydown', input, { key: 'Enter' });
  assert.equal(entry.sectionId, '42');
  assert.equal(input.value, '1e3');
  assert.match(document.getElementById(input.getAttribute('aria-describedby')).textContent, /digits/i);
  input.value = '';
  h.fire('keydown', input, { key: 'Enter' });
  assert.equal(entry.sectionId, '');
});
// Hiding Subnet leaves the section-name inputs visible; Enter must not dereference a missing field.
test('Enter with Subnet hidden preserves the metadata draft without submitting', t => {
  const h=uiDom(t);
  const container=h.element('div',{},document.body);
  const row=h.element('tr',{className:'forest-input-row'},container);
  const name=h.element('input',{className:'forest-input-name',value:'Pending name'},row);
  let calls=0;
  attachInputRowHandlers(container,()=>calls++);
  assert.doesNotThrow(()=>h.fire('keydown',name,{key:'Enter'}));
  assert.equal(calls,0);assert.equal(name.value,'Pending name');
});
