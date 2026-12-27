// Behavioural coverage for view modules that previously had little or none:
// column controls, the notes popup, toasts, input validation, downloads and
// the hero animation's timer lifecycle.
import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import { attachColumnControls, resetColumnLayout } from '../src/js/views/column-controls.js';
import { showNotesPopup } from '../src/js/views/notes-popup.js';
import { showToast, initToast } from '../src/js/ui/toast.js';
import { applyDigitValidation, applyLengthValidation, applySubnetValidation } from '../src/js/views/input-validation.js';
import { downloadBlob } from '../src/js/ui/download.js';
import { COLUMN_DEFS } from '../src/js/views/table-render-constants.js';
import { isSimpleMode } from '../src/js/ui/simple-mode.js';
import { Subnet } from '../src/js/core/subnet.js';
import { computeVlan as computeLegacy } from '../src/js/core/vlan-macro-legacy.js';
import { fakeDocument } from './helpers/fake-dom.js';
import { splitterHarness } from './helpers/splitter-harness.js';

// Swap globals for one test and always put them back.
function withGlobals(values, run) {
  const previous = {};
  for (const key of Object.keys(values)) { previous[key] = globalThis[key]; globalThis[key] = values[key]; }
  try { return run(); } finally { Object.assign(globalThis, previous); }
}

// A click whose target matches exactly one control class inside the header.
function headerClick(cls, props = {}) {
  const thead = { querySelectorAll: () => props.headers ?? [] };
  const control = { dataset: props.dataset ?? {}, classList: { contains: name => (props.classes ?? []).includes(name) },
    getBoundingClientRect: () => props.rect ?? { left: 0, width: 0 }, closest: () => props.th ?? null };
  return { stopPropagation() {}, target: { closest: sel => (sel === 'thead' ? thead : sel === cls ? control : null) } };
}

describe('column controls', () => {
  function wire(order, visible, callbacks = {}) {
    const container = fakeDocument().createElement('div');
    const colOrder = [...order];
    const visibleCols = new Set(visible);
    attachColumnControls(container, () => ({ colOrder, visibleCols }), mutate => mutate(), callbacks);
    return { click: event => container.listeners.get('click')(event), colOrder, visibleCols };
  }

  it('ignores clicks outside the table header', () => {
    const ui = wire(['subnet', 'name', 'join'], ['subnet', 'name', 'join']);
    ui.click({ target: { closest: () => null } });
    assert.deepEqual(ui.colOrder, ['subnet', 'name', 'join']);
  });

  it('moves a column right past hidden columns', () => {
    const ui = wire(['subnet', 'range', 'name', 'join'], ['subnet', 'name', 'join']);
    ui.click(headerClick('.col-arrow', { dataset: { col: 'subnet' }, classes: ['col-arrow-right'] }));
    assert.deepEqual(ui.colOrder, ['name', 'range', 'subnet', 'join']);
  });

  it('does not move the first column left or the last column right', () => {
    const ui = wire(['subnet', 'name', 'join'], ['subnet', 'name', 'join']);
    ui.click(headerClick('.col-arrow', { dataset: { col: 'subnet' }, classes: ['col-arrow-left'] }));
    ui.click(headerClick('.col-arrow', { dataset: { col: 'name' }, classes: ['col-arrow-right'] }));
    assert.deepEqual(ui.colOrder, ['subnet', 'name', 'join']);
  });

  it('hides a column but never join or the last one standing', () => {
    const ui = wire(['subnet', 'name', 'join'], ['subnet', 'name']);
    ui.click(headerClick('.col-hide-btn', { dataset: { col: 'join' } }));
    ui.click(headerClick('.col-hide-btn', { dataset: { col: 'name' } }));
    assert.deepEqual([...ui.visibleCols], ['subnet']);
    ui.click(headerClick('.col-hide-btn', { dataset: { col: 'subnet' } }));
    assert.deepEqual([...ui.visibleCols], ['subnet']);
  });

  it('restores a hidden column in front of the header under its chip', () => {
    const th = (col, left) => ({ dataset: { col }, getBoundingClientRect: () => ({ left, width: 10 }) });
    const ui = wire(['subnet', 'name', 'range', 'join'], ['subnet', 'name', 'join']);
    ui.click(headerClick('.col-restore-btn', {
      dataset: { col: 'range' }, rect: { left: 18, width: 4 }, headers: [th('subnet', 0), th('name', 20)],
    }));
    assert.deepEqual(ui.colOrder, ['subnet', 'range', 'name', 'join']);
    assert.ok(ui.visibleCols.has('range'));
  });

  it('restores before join when the chip sits right of every header', () => {
    const ui = wire(['range', 'subnet', 'join'], ['subnet', 'join']);
    ui.click(headerClick('.col-restore-btn', { dataset: { col: 'range' }, rect: { left: 500, width: 4 } }));
    assert.deepEqual(ui.colOrder, ['subnet', 'range', 'join']);
  });

  it('asks before resetting and respects a refusal', () => {
    let resets = 0;
    const ui = wire(['subnet', 'join'], ['subnet', 'join'], { onResetLayout: () => resets++ });
    withGlobals({ confirm: () => false }, () => ui.click(headerClick('.col-reset-btn')));
    assert.equal(resets, 0);
    withGlobals({ confirm: () => true }, () => ui.click(headerClick('.col-reset-btn')));
    assert.equal(resets, 1);
  });

  it('opens settings for the clicked column', () => {
    let opened = null;
    const th = { dataset: { col: 'range' } };
    const ui = wire(['subnet', 'join'], ['subnet', 'join'], { onSettingsClick: (el, col) => { opened = [el, col]; } });
    ui.click(headerClick('.col-settings-label', { th }));
    assert.deepEqual(opened, [th, 'range']);
  });
});

describe('resetColumnLayout', () => {
  it('restores the default order and visibility in place', () => {
    const colOrder = ['notes', 'subnet'];
    const visibleCols = new Set(['notes']);
    const sameOrder = colOrder, sameVisible = visibleCols;
    resetColumnLayout(colOrder, visibleCols, COLUMN_DEFS);
    assert.equal(colOrder, sameOrder);
    assert.equal(visibleCols, sameVisible);
    assert.deepEqual(colOrder, COLUMN_DEFS.map(c => c.key));
    assert.deepEqual([...visibleCols], COLUMN_DEFS.filter(c => c.defaultOn).map(c => c.key));
  });
});

describe('notes popup', () => {
  function open(run) {
    const document = fakeDocument();
    const frames = [];
    return withGlobals({ document, window: { innerHeight: 600, innerWidth: 800 }, requestAnimationFrame: fn => frames.push(fn) }, () => {
      const anchor = document.createElement('span');
      const calls = { saved: [], cancelled: 0 };
      const show = () => showNotesPopup(anchor, 'old', v => calls.saved.push(v), () => calls.cancelled++);
      return run({ document, frames, anchor, calls, show });
    });
  }
  const textarea = popup => popup.querySelector('textarea');
  const button = (popup, cls) => popup.querySelectorAll('button').find(b => b.className === cls);

  it('saves the edited text exactly once and returns focus', () => open(({ document, anchor, calls, show }) => {
    const popup = show();
    assert.equal(textarea(popup).value, 'old');
    textarea(popup).value = 'new';
    button(popup, 'notes-save-btn').click();
    button(popup, 'notes-save-btn').click();
    assert.deepEqual(calls.saved, ['new'], 'a second click on a closed popup must not save again');
    assert.equal(document.body.children.length, 0);
    assert.equal(document.activeElement, anchor);
    assert.equal(calls.cancelled, 0);
  }));

  it('cancels on the cancel button and on Escape', () => open(({ calls, show }) => {
    button(show(), 'notes-cancel-btn').click();
    assert.equal(calls.cancelled, 1);
    const popup = show();
    popup.listeners.get('keydown')({ key: 'a' });
    assert.equal(calls.cancelled, 1);
    popup.listeners.get('keydown')({ key: 'Escape' });
    assert.equal(calls.cancelled, 2);
  }));

  it('opening a second popup cancels the first', () => open(({ document, calls, show }) => {
    show();
    show();
    assert.equal(calls.cancelled, 1);
    assert.equal(document.body.children.length, 1);
  }));

  it('dismisses on an outside click but not on a press inside', () => open(({ document, frames, calls, show }) => {
    const popup = show();
    frames.forEach(fn => fn());
    const outside = document.listeners.get('click');
    outside({ target: textarea(popup) });
    assert.equal(calls.cancelled, 0);
    outside({ target: document.createElement('div') });
    assert.equal(calls.cancelled, 1);
    assert.equal(document.listeners.has('click'), false);
  }));

  it('does not steal focus from an outside input', () => open(({ document, frames, calls, show }) => {
    show(); frames.forEach(fn => fn());
    const destination = document.createElement('input');
    destination.focus();
    document.listeners.get('click')({ target: destination });
    assert.equal(document.activeElement, destination);
    assert.equal(calls.cancelled, 1);
  }));

  it('does not arm the outside-click listener if already closed', () => open(({ document, frames, show }) => {
    button(show(), 'notes-cancel-btn').click();
    frames.forEach(fn => fn());
    assert.equal(document.listeners.has('click'), false);
  }));
});

describe('toast', () => {
  function withToasts(run) {
    const document = fakeDocument();
    const container = document.createElement('div');
    container.removeChild = child => child.remove();
    document.getElementById = id => (id === 'toast-container' ? container : null);
    const timers = [];
    const realCreate = document.createElement;
    document.createElement = tag => {
      const el = realCreate(tag);
      Object.defineProperty(el, 'parentNode', { get() { return this.parent && this.parent.children.includes(this) ? this.parent : null; } });
      return el;
    };
    return withGlobals({ document, setTimeout: fn => timers.push(fn) }, () => { initToast(); return run({ container, timers }); });
  }

  it('announces politely and escapes the message', () => withToasts(({ container }) => {
    assert.equal(container.getAttribute('aria-live'), 'polite');
    showToast('<img src=x onerror=1>', 'error');
    const toast = container.children[0];
    assert.match(toast.className, /toast-error/);
    assert.match(toast.innerHTML, /&lt;img src=x onerror=1&gt;/);
    assert.doesNotMatch(toast.innerHTML, /<img/);
  }));

  it('falls back to the info icon for an unknown type', () => withToasts(({ container }) => {
    showToast('hi', 'nonsense');
    showToast('hi', 'info');
    const icon = html => html.match(/toast-icon">(.*?)<\/span>/s)[1];
    assert.equal(icon(container.children[0].innerHTML), icon(container.children[1].innerHTML));
  }));

  it('is removed when clicked, and again-safe when timers fire later', () => withToasts(({ container, timers }) => {
    showToast('bye');
    const toast = container.children[0];
    toast.click();
    assert.match(toast.className, /toast-exit/);
    timers.forEach(fn => fn());
    assert.equal(container.children.length, 0);
  }));
});

describe('input validation styling', () => {
  function field(value) {
    const input = fakeDocument().createElement('input');
    input.value = value;
    return input;
  }
  const state = input => ['input-valid', 'input-invalid'].filter(c => input.classList.contains(c)).join();

  it('digit fields: neutral when empty, green for digits, red otherwise', () => {
    assert.deepEqual(['', '42', '4a'].map(v => { const i = field(v); applyDigitValidation(i); return state(i); }),
      ['', 'input-valid', 'input-invalid']);
  });

  it('length fields: neutral when empty, green within the limit, red over it', () => {
    assert.deepEqual(['', 'abc', 'abcd'].map(v => { const i = field(v); applyLengthValidation(i, 3); return state(i); }),
      ['', 'input-valid', 'input-invalid']);
  });

  it('a field flips back from invalid to valid as the user corrects it', () => {
    const input = field('4a');
    applyDigitValidation(input);
    input.value = '4';
    applyDigitValidation(input);
    assert.equal(state(input), 'input-valid');
  });

  it('subnet fields accept IPv6 and reject a dotted mask on IPv6', () => withGlobals({ document: fakeDocument() }, () => {
    const good = field('2001:db8::/64');
    applySubnetValidation(good);
    assert.equal(state(good), 'input-valid');
    const bad = field('2001:db8::/255.255.0.0');
    applySubnetValidation(bad);
    assert.equal(state(bad), 'input-invalid');
  }));
});

describe('downloadBlob', () => {
  it('clicks a named link and revokes the URL only afterwards', () => {
    const document = fakeDocument();
    const events = [];
    const timers = [];
    let link;
    const create = document.createElement;
    document.createElement = tag => { link = create(tag); link.click = () => events.push('click'); return link; };
    const URL = { createObjectURL: () => 'blob:1', revokeObjectURL: url => events.push('revoke ' + url) };
    withGlobals({ document, URL, setTimeout: fn => timers.push(fn) }, () => {
      downloadBlob({}, 'plan.json');
      assert.equal(link.href, 'blob:1');
      assert.equal(link.download, 'plan.json');
      assert.deepEqual(events, ['click']);
      timers.forEach(fn => fn());
      assert.deepEqual(events, ['click', 'revoke blob:1']);
    });
  });
});

describe('legacy VLAN evaluator overflow guards', () => {
  // Frozen interpreter, but these two exits had never been executed by a test.
  const subnet = Subnet.parse('10.1.50.0/24');
  it('reports a non-numeric result', () => {
    const result = computeLegacy('9'.repeat(400) + '*0', subnet, '', 0);
    assert.equal(result.valid, false);
    assert.match(result.error, /not a number/);
  });

  it('reports a non-integer result', () => {
    const result = computeLegacy('9'.repeat(400), subnet, '', 0);
    assert.equal(result.valid, false);
    assert.match(result.error, /not an integer/);
  });
});

// Keeps the real timers out of reach so the animation can be stepped by hand.
test('hero animation stops typing into an input a re-render detached', async () => {
  let pending = [];
  let seq = 0;
  const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const { wireHeroInput } = await import('../src/js/views/hero-animation.js');
  const store = new Map();
  const cls = { add() {}, remove() {}, contains: () => false };
  const span = () => ({ textContent: '', style: {} });
  function heroInput() {
    const writes = { n: 0 };
    const lines = [0, 1, 2].map(() => { const s = span(), c = span(); return { classList: cls, querySelector: q => (q === '.hero-tagline' ? s : c), s }; });
    const terminal = { querySelectorAll: q => (q === '.hero-tagline-line' ? lines : lines.map(l => l.s)) };
    let value = '';
    const input = { isConnected: true, classList: cls, offsetLeft: 0, parentElement: { querySelector: () => ({ style: {} }) },
      closest: q => (q === '.hero-terminal' ? terminal : q === '.hero-input-wrapper' ? { classList: cls } : null),
      addEventListener() {}, getAttribute: () => null, setAttribute() {}, insertAdjacentElement() {},
      get value() { return value; }, set value(v) { value = v; writes.n++; } };
    return { input, writes };
  }
  const keyListeners = [];
  const globals = {
    setTimeout: fn => { pending.push({ id: ++seq, fn }); return seq; },
    clearTimeout: id => { pending = pending.filter(t => t.id !== id); },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    window: { matchMedia: () => ({ matches: false }) },
    getComputedStyle: () => ({ paddingLeft: '0', fontWeight: '400', fontSize: '12px', fontFamily: 'm' }),
    document: { getElementById: () => null,
      createElement: () => ({ getContext: () => ({ measureText: () => ({ width: 1 }) }), setAttribute() {}, id: '' }),
      addEventListener: (_t, fn) => keyListeners.push(fn),
      removeEventListener: (_t, fn) => keyListeners.splice(keyListeners.indexOf(fn), 1) },
  };
  try {
    withGlobals(globals, () => {
      const first = heroInput();
      wireHeroInput(first.input, () => {});
      first.input.isConnected = false;
      const second = heroInput();
      wireHeroInput(second.input, () => {});
      const before = first.writes.n;
      for (let i = 0; i < 400 && pending.length; i++) pending.shift().fn();
      assert.equal(first.writes.n, before, 'the detached input must receive no further typing');
      assert.ok(second.writes.n > 0, 'the live input keeps animating');
      assert.equal(pending.length, 1, 'exactly one timer chain survives');

      // A stale key listener removes itself the first time it sees its input gone.
      [...keyListeners].forEach(fn => fn({ key: 'Shift', target: null }));
      assert.equal(keyListeners.length, 1);
    });
  } finally { Object.assign(globalThis, real); }
});

// Last: the harness replaces document/localStorage for the rest of the file.
test('Reset restores the default columns without leaving Advanced mode', async () => {
  const { view } = await splitterHarness();
  const ctx = () => view.buildWireContext();
  ctx().onSubnetSubmit(Subnet.parse('10.0.0.0/24'), '', '');
  ctx().commitFull(() => { ctx().visibleCols.add('vlan'); ctx().visibleCols.delete('range'); });
  const pad = ctx().cellPad.value;
  assert.equal(isSimpleMode(), false);
  ctx().commitFull(() => resetColumnLayout(ctx().colOrder, ctx().visibleCols, COLUMN_DEFS));
  assert.equal(isSimpleMode(), false, 'Reset must not switch to Simple mode');
  assert.equal(ctx().cellPad.value, pad, 'Reset must not change padding');
  assert.deepEqual([...ctx().visibleCols], COLUMN_DEFS.filter(c => c.defaultOn).map(c => c.key));
  assert.equal('resetToSimpleMode' in ctx(), false);
});
