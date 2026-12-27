import test from 'node:test';
import assert from 'node:assert/strict';
import { uiDom } from './helpers/ui-dom.js';
import { initConsole } from '../src/js/ai/console.js';

test('console treats JSON as text and requires an unchanged, current preview', t => {
  const h = uiDom(t);
  const elements = {};
  for (const key of ['link', 'panel', 'input', 'output', 'status', 'preview', 'apply',
    'inspect','details','allow-overlap','clear','replace','copy','review',
    'plan', 'subnets', 'overlaps', 'help', 'undo', 'redo']) {
    elements[key] = h.element('button', { id: 'ai-' + key }, document.body);
  }
  h.element('div', { id: 'splitter' }, document.body);
  h.window.scrollTo = () => {};
  location.pathname = '/';
  h.install('history', { pushState: (_, title, path) => { location.pathname = path; } });
  const { link, panel, input, output, status, preview, apply } = elements;
  panel.hidden = true;
  let notify, writes = 0;
  const api = {
    revision: 1, subscribe: fn => { notify = fn; },
    discardProposal() {}, inspect: () => ({summary:{leaves:0}}), details: () => ({plan:{}}),
    propose: plan => ({ success: true, proposalId:'test', warnings:[], wouldChange: true, revision: 1, plan }),
    apply: () => { writes++; return { success: true }; },
    batch: () => { writes++; return { success: true }; },
    getPlan: () => ({}), getSubnets: () => [], getOverlaps: () => [], help: () => ({}),
    undo: () => ({}), redo: () => ({}),
  };
  initConsole(api);
  link.click();
  assert.equal(location.pathname, '/ai');
  assert.equal(panel.hidden, false);
  elements.clear.click();
  assert.equal(input.value,'');
  elements.replace.click();
  assert.equal(document.activeElement,input);
  input.value = 'alert(1)';
  preview.click();
  assert.match(status.textContent, /JSON/);
  assert.equal(apply.disabled, true);
  input.value = '{"notes":"<img onerror=alert(1)>"}';
  preview.click();
  assert.match(output.value, /<img/);
  elements.details.click();
  assert.match(output.value,/plan/);
  assert.equal(apply.disabled, false);
  input.value = '[]';
  apply.click();
  assert.equal(writes, 0);
  preview.click();
  notify();
  assert.equal(apply.disabled, true);
  preview.click();
  h.fire('input', input);
  assert.equal(apply.disabled, true);
  preview.click();
  apply.click();
  assert.equal(writes, 1);
  for (const key of ['plan','subnets','overlaps','help','undo','redo']) elements[key].click();
  link.click();
  assert.equal(location.pathname, '/');
  assert.equal(panel.hidden, true);
});
