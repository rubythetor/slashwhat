import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getTheme, getThemedLogoSource, setTheme, initTheme } from '../src/js/ui/theme.js';
import { initGlobalEventHandlers } from '../src/js/views/global-events.js';

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;
const originalLocation = globalThis.location;
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let values;
let attrs;
let logo;
let toggle;

// Keep a small real event boundary so notification tests exercise dispatch and listeners.
function makePage() {
  const doc = new EventTarget();
  attrs = new Map([['data-theme', 'light']]);
  logo = {
    src: 'img/logo-light.png',
    getAttribute(name) { return name === 'src' ? this.src : null; },
    setAttribute(name, value) { if (name === 'src') this.src = value; },
  };
  toggle = new EventTarget();
  toggle.checked = false;
  toggle.attrs = new Map();
  toggle.setAttribute = (key, value) => toggle.attrs.set(key, value);
  doc.documentElement = {
    setAttribute: (key, value) => attrs.set(key, value),
    getAttribute: key => attrs.get(key) ?? null,
  };
  doc.querySelectorAll = selector => selector === '[data-theme-logo]' ? [logo] : [];
  doc.getElementById = id => id === 'theme-toggle' ? toggle : null;
  doc.querySelector = () => null;
  doc.visibilityState = 'visible';
  globalThis.document = doc;
  globalThis.window = new EventTarget();
  globalThis.location = { origin: 'https://slashwhat.net' };
  values = new Map();
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

beforeEach(() => {
  makePage();
  setTheme('light');
});

afterEach(() => {
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
  globalThis.location = originalLocation;
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else delete globalThis.localStorage;
});

describe('theme state', () => {
  it('defaults to light without a saved choice and does not follow OS dark mode', () => {
    window.matchMedia = () => { throw new Error('OS preference is not the default'); };
    values.clear();

    initTheme();

    assert.equal(getTheme(), 'light');
    assert.equal(attrs.get('data-theme'), 'light');
    assert.equal(toggle.checked, false);
  });

  it('keeps an explicitly saved dark choice at startup', () => {
    values.set('theme', 'dark');

    initTheme();

    assert.equal(getTheme(), 'dark');
    assert.equal(attrs.get('data-theme'), 'dark');
    assert.equal(logo.src, 'img/logo-dark.png');
    assert.equal(toggle.checked, true);
    assert.equal(toggle.attrs.get('aria-checked'), 'true');
  });

  it('normalizes an invalid saved choice to light', () => {
    values.set('theme', 'sepia');

    initTheme();

    assert.equal(getTheme(), 'light');
    assert.equal(attrs.get('data-theme'), 'light');
    assert.equal(values.get('theme'), 'light');
    assert.equal(getThemedLogoSource('sepia'), 'img/logo-light.png');
  });

  it('updates visible theme and logo when storage access is blocked', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('blocked', 'SecurityError'); },
    });

    assert.doesNotThrow(() => setTheme('dark'));
    assert.equal(getTheme(), 'dark');
    assert.equal(attrs.get('data-theme'), 'dark');
    assert.equal(logo.src, 'img/logo-dark.png');
  });

  it('updates visible theme when storage writes fail', () => {
    globalThis.localStorage = {
      getItem: () => null,
      setItem() { throw new DOMException('full', 'QuotaExceededError'); },
    };

    assert.doesNotThrow(() => setTheme('dark'));
    assert.equal(attrs.get('data-theme'), 'dark');
    assert.equal(toggle.attrs.get('aria-checked'), 'true');
  });

  it('notifies only after a real change and after the DOM is updated', () => {
    const observed = [];
    document.addEventListener('themechange', () => observed.push(attrs.get('data-theme')));

    setTheme('light');
    setTheme('dark');
    setTheme('dark');
    setTheme('light');

    assert.deepEqual(observed, ['dark', 'light']);
  });

  it('uses the checkbox to change theme despite failed persistence', () => {
    initTheme();
    globalThis.localStorage = {
      getItem: () => null,
      setItem() { throw new DOMException('full', 'QuotaExceededError'); },
    };
    toggle.checked = true;

    assert.doesNotThrow(() => toggle.dispatchEvent(new Event('change')));
    assert.equal(getTheme(), 'dark');
    assert.equal(attrs.get('data-theme'), 'dark');
  });
});

describe('global theme event wiring', () => {
  it('invokes the optional callback on changed themes', () => {
    const renderedThemes = [];
    initGlobalEventHandlers({
      onThemeChange: () => renderedThemes.push(getTheme()),
      onModeToggle: () => {},
      onFlush: () => {},
      hasEntries: () => false,
    });

    setTheme('dark');
    setTheme('dark');
    setTheme('light');

    assert.deepEqual(renderedThemes, ['dark', 'light']);
  });
});
