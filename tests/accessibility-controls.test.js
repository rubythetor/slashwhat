import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderTableHeader } from '../src/js/views/table-render.js';
import { renderBelowTableControls, attachColorControlHandlers, showManualColorPicker } from '../src/js/views/color-controls.js';
import { anchorAndShow, closeHeaderMenu, createOption } from '../src/js/views/header-menus.js';

// Generated HTML, rather than source text, protects the keyboard contract of controls users encounter.
test('table and below-table actions render native buttons with stable focus keys', () => {
  const header = renderTableHeader(['subnet', 'range', 'hosts', 'join'], new Set(['subnet', 'range', 'join']), 1, {});
  assert.match(header, /<button[^>]*class="col-hidden-item col-restore-btn"[^>]*data-col="hosts"[^>]*data-focus-key="column-restore-hosts"/);
  assert.match(header, /<button[^>]*class="col-hidden-item col-reset-btn"/);
  assert.match(header, /<button[^>]*class="col-settings-label"[^>]*data-focus-key="column-settings-range"/);

  const controls = renderBelowTableControls({ mode: 'alternating', theme: 'Default', altColors: ['#000', '#fff'] }, true, false);
  assert.match(controls, /<button[^>]*class="table-control-group tooltip-toggle-label"[^>]*aria-pressed="true"/);
  assert.match(controls, /<button[^>]*class="table-control-group warnings-toggle-label"[^>]*aria-pressed="false"/);
  assert.match(controls, /<button[^>]*class="table-control-group color-mode-label"[^>]*data-focus-key="color-mode"/);
  assert.match(controls, /<button[^>]*class="alt-color-btn"[^>]*data-alt-idx="0"[^>]*aria-label="Color A"/);
  assert.match(controls, /<button[^>]*class="padding-btn row-font-up"[^>]*data-focus-key="row-font-up"/);
  assert.match(controls, /<button[^>]*class="padding-btn padding-down"[^>]*data-focus-key="padding-down"/);
});

// A small DOM boundary preserves real menu creation, click, and focus behavior without third-party dependencies.
function fakeDom() {
  const listeners = new Map();
  const document = {
    activeElement: null,
    body: null,
    createElement(tagName) {
      const el = {
        tagName: tagName.toUpperCase(), children: [], style: {}, attributes: {}, listeners: new Map(),
        classList: { add(name) { el.className = `${el.className || ''} ${name}`.trim(); } },
        appendChild(child) { this.children.push(child); child.parent = this; return child; },
        setAttribute(name, value) { this.attributes[name] = String(value); },
        getAttribute(name) { return this.attributes[name] ?? null; },
        addEventListener(name, fn) { this.listeners.set(name, fn); },
        focus() { document.activeElement = this; },
        contains(element) { return element === this || this.children.some(child => child.contains(element)); },
        remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); },
        getBoundingClientRect() { return { left: 0, top: 0, bottom: 20, width: 100, height: 40 }; },
        querySelector(selector) {
          if (selector !== 'button') return null;
          for (const child of this.children) {
            if (child.tagName === 'BUTTON') return child;
            const nested = child.querySelector(selector);
            if (nested) return nested;
          }
          return null;
        },
        querySelectorAll(selector) {
          return this.children.flatMap(child => [...(selector.split(',').some(tag => child.tagName === tag.trim().toUpperCase()) ? [child] : []), ...child.querySelectorAll(selector)]);
        },
        click() { this.listeners.get('click')?.({ stopPropagation() {} }); },
      };
      return el;
    },
    querySelector(selector) { return selector === '.range-style-menu' ? this.body.children.find(c => c.className === 'range-style-menu') || null : null; },
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name); },
  };
  document.body = document.createElement('body');
  return { document, listeners };
}

test('menu options are native buttons and Escape returns focus to the trigger', () => {
  const previous = { document: globalThis.document, window: globalThis.window, requestAnimationFrame: globalThis.requestAnimationFrame };
  const { document, listeners } = fakeDom();
  globalThis.document = document;
  globalThis.window = { innerHeight: 600 };
  globalThis.requestAnimationFrame = fn => fn();
  try {
    let selected = false;
    const trigger = document.createElement('button');
    trigger.setAttribute('data-focus-key', 'column-settings-range');
    trigger.focus();
    const menu = document.createElement('div');
    menu.className = 'range-style-menu';
    const option = createOption('Short', '', true, () => { selected = true; });
    menu.appendChild(option);
    anchorAndShow(menu, trigger);
    assert.equal(trigger.attributes['aria-expanded'], 'true');
    assert.equal(option.tagName, 'BUTTON');
    assert.equal(option.attributes['aria-pressed'], 'true');
    assert.equal(option.attributes['data-focus-key'], 'column-settings-range');
    assert.equal(document.activeElement, option);
    option.click();
    assert.equal(selected, true);
    listeners.get('keydown')?.({ key: 'Escape', preventDefault() {} });
    assert.equal(document.querySelector('.range-style-menu'), null);
    assert.equal(document.activeElement, trigger);
    assert.equal(trigger.attributes['aria-expanded'], 'false');
    anchorAndShow(menu, trigger);
    closeHeaderMenu();
    assert.equal(document.activeElement, trigger, 'closing an unchanged selection must restore focus too');
  } finally {
    closeHeaderMenu();
    Object.assign(globalThis, previous);
  }
});

test('theme rows and manual color swatches are keyboard-selectable buttons', () => {
  const previous = { document: globalThis.document, window: globalThis.window, requestAnimationFrame: globalThis.requestAnimationFrame };
  const { document } = fakeDom();
  globalThis.document = document;
  globalThis.window = { innerHeight: 600 };
  globalThis.requestAnimationFrame = fn => fn();
  try {
    const trigger = document.createElement('button');
    const config = { mode: 'sibling', theme: 'Pastel', altColors: ['#000', '#fff'] };
    const container = document.createElement('div');
    let chosenTheme = null;
    attachColorControlHandlers(container, () => config, next => { chosenTheme = next.theme; });
    container.listeners.get('click')({ target: { closest: selector => selector === '.color-theme-label' ? trigger : null }, stopPropagation() {} });
    const themeMenu = document.querySelector('.range-style-menu');
    const themeRow = themeMenu.children[1];
    assert.equal(themeRow.tagName, 'BUTTON');
    assert.equal(themeRow.attributes['aria-pressed'], 'true');
    themeRow.click();
    assert.equal(chosenTheme, 'Pastel');

    showManualColorPicker(trigger, '42', config, null, (_id, color) => { chosenTheme = color; });
    const picker = document.querySelector('.range-style-menu');
    const swatch = picker.children[1].children[1].children[0];
    assert.equal(swatch.tagName, 'BUTTON');
    assert.match(swatch.attributes['aria-label'], /color 1$/);
    swatch.click();
    assert.match(chosenTheme, /^#/);
    assert.equal(picker.children.at(-1).tagName, 'BUTTON');
  } finally {
    closeHeaderMenu();
    Object.assign(globalThis, previous);
  }
});
