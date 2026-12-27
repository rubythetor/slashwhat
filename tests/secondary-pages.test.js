import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uiDom } from './helpers/ui-dom.js';
import { initAmbient } from '../src/js/ui/page-utils.js';
import { getAmbientThemeColors } from '../src/js/core/color-themes.js';

// Execute the real page entrypoint: tab selection, theme and ambient initialization belong together.
test('guide shell boots and switches tabs without discarding theme preferences', async t => {
  const h = uiDom(t), body = h.document.body;
  const tabs = h.element('nav', { className: 'tab-bar' }, body);
  const first = h.element('button', { className: 'tab active', dataset: { tab: 'first' } }, tabs);
  const second = h.element('button', { className: 'tab', dataset: { tab: 'second' } }, tabs);
  const firstPanel = h.element('section', { className: 'tab-panel active', id: 'panel-first' }, body);
  const secondPanel = h.element('section', { className: 'tab-panel', id: 'panel-second' }, body);
  const ambient = h.element('div', { className: 'ambient-bg' }, body);
  h.storage.set('theme', 'dark');
  h.storage.set('slashwhat-autosave', JSON.stringify({ colorConfig: { theme: 'Ocean' } }));
  await import('../src/js/page-shell.js');
  const colors = getAmbientThemeColors('Ocean');
  assert.equal(ambient.style['--ambient-c1'], colors[0]);
  assert.equal(h.document.documentElement.style['--accent-c1'], colors[0]);
  assert.equal(ambient.children.length, 2);
  second.click();
  assert.equal(second.getAttribute('aria-selected'), 'true');
  assert.equal(first.getAttribute('aria-selected'), 'false');
  assert.ok(secondPanel.classList.contains('active'));
  assert.ok(!firstPanel.classList.contains('active'));
  tabs.click();
  assert.ok(secondPanel.classList.contains('active'), 'clicking tab-bar whitespace keeps selection');
});

// Palette reads are optional: corrupt or blocked storage must leave secondary pages usable.
for (const raw of [null, '{bad', 'null', JSON.stringify({ colorConfig: { theme: 'constructor' } })]) {
  test(`ambient initialization tolerates stored preference ${raw}`, t => {
    const h = uiDom(t);
    if (raw) h.storage.set('slashwhat-autosave', raw);
    h.document.documentElement.setAttribute('data-theme', 'light');
    const ambient = h.element('div', { className: 'ambient-bg' }, h.document.body);
    initAmbient();
    assert.match(ambient.style['--ambient-c1'], /^#[0-9a-f]{6}$/i);
    assert.notEqual(h.document.documentElement.style['--accent-c1'], ambient.style['--ambient-c1']);
  });
}

test('ambient decorations are optional when storage is inaccessible', t => {
  const h = uiDom(t);
  h.install('localStorage', { getItem() { throw new Error('blocked'); } });
  assert.doesNotThrow(initAmbient);
});

// Exercise fetch response ordering through real public card events, not private modal functions.
test('source viewer handles keyboard access, response races, errors and focus restoration', async t => {
  const h = uiDom(t), body = h.document.body;
  const card = h.element('div', { className: 'module', dataset: { path: 'core/parse.js' } }, body);
  h.element('strong', { textContent: 'parse.js' }, card);
  const second = h.element('div', { className: 'module', dataset: { path: 'core/ipv4.js' } }, body);
  h.element('strong', { textContent: 'ipv4.js' }, second);
  const invalid = h.element('div', { className: 'module', dataset: { path: '../private.js' }, textContent: 'invalid' }, body);
  const requests = [];
  h.install('fetch', url => new Promise(resolve => requests.push({ url, resolve })));
  const response = text => ({ ok: true, headers: { get: () => 'text/javascript' }, text: async () => text });
  const tick = () => new Promise(setImmediate);
  await import('../src/js/about.js');
  assert.equal(card.getAttribute('role'), 'button');
  assert.equal(card.getAttribute('tabindex'), '0');
  h.fire('keydown', card, { key: 'Escape' });
  invalid.click();
  assert.equal(requests.length, 0);
  h.fire('keydown', card, { key: 'Enter' });
  assert.equal(h.document.querySelector('code').textContent, 'Loading…');
  const tab = h.fire('keydown', h.document.activeElement, { key: 'Tab' });
  assert.equal(tab.defaultPrevented, true);
  assert.equal(h.document.activeElement, h.document.querySelector('.code-modal-close'));
  second.click();
  requests[1].resolve(response('export const newest = true;')); await tick();
  requests[0].resolve(response('export const old = true;')); await tick();
  assert.equal(h.document.querySelector('code').textContent, 'export const newest = true;');
  assert.equal(h.document.getElementById('code-modal-label').textContent, 'ipv4.js');
  h.document.querySelector('.code-modal-close').click();
  assert.equal(h.document.activeElement, second);
  assert.ok(!h.document.querySelector('.code-modal-overlay').classList.contains('active'));
  h.fire('keydown', card, { key: ' ' });
  h.fire('keydown', card, { key: 'Escape' });
  requests[2].resolve(response('export const tooLate = true;')); await tick();
  assert.equal(h.document.querySelector('code').textContent, 'Loading…');
  h.install('fetch', async () => ({ ok: false }));
  card.click(); await tick();
  assert.match(h.document.querySelector('code').textContent, /Could not load JavaScript source/);
  h.document.querySelector('.code-modal').click();
  assert.ok(h.document.querySelector('.code-modal-overlay').classList.contains('active'));
  h.document.querySelector('.code-modal-overlay').click();
  assert.ok(!h.document.querySelector('.code-modal-overlay').classList.contains('active'));
});
