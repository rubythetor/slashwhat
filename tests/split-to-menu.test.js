import { createApplication } from '../src/js/api/application.js';
import { replaceForest, getEntries } from '../src/js/core/forest.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDocument } from './helpers/fake-dom.js';
import { attachSplitToHandlers } from '../src/js/views/split-to-menu.js';
import { closeHeaderMenu } from '../src/js/views/header-menus.js';
import { Subnet } from '../src/js/core/subnet.js';
import { buildTreeKeepingIds, getLeaves, setNextNodeId } from '../src/js/core/splitter.js';
import { serializeForest } from '../src/js/core/config.js';

// Retain multiple handlers per event: Split To has both navigation and Tab dismissal.
function events(target) {
  const handlers = new Map();
  target.addEventListener = (type, fn) => {
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type).add(fn);
  };
  target.removeEventListener = (type, fn) => handlers.get(type)?.delete(fn);
  target.emit = (type, event) => [...(handlers.get(type) ?? [])].forEach(fn => fn(event));
  return target;
}

// Use real previews and batch mutations; mock only browser layout and observation.
function setup(t, cidr = '192.0.2.0/28', template = '') {
  const previous = { document: globalThis.document, window: globalThis.window,
    requestAnimationFrame: globalThis.requestAnimationFrame, MutationObserver: globalThis.MutationObserver,
    setTimeout: globalThis.setTimeout };
  const document = globalThis.document = events(fakeDocument());
  const create = document.createElement.bind(document);
  document.createElement = tag => {
    const el = events(create(tag));
    el.dataset = {};
    const all = el.querySelectorAll.bind(el);
    el.querySelectorAll = selector => selector === '.split-to-option'
      ? all('button').filter(button => button.className === 'split-to-option') : all(selector);
    el.click = () => el.emit('click', { stopPropagation() {} });
    return el;
  };
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  globalThis.requestAnimationFrame = fn => fn();
  const timers = [], observers = [];
  globalThis.setTimeout = fn => timers.push(fn);
  globalThis.MutationObserver = class {
    constructor(fn) { this.notify = fn; this.disconnected = false; observers.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; }
  };
  t.after(() => { closeHeaderMenu(); Object.assign(globalThis, previous); });
  setNextNodeId(0);
  const root = buildTreeKeepingIds(Subnet.parse(cidr));
  const entry = { id: 0, tree: root, vlanTemplate: template };
  const container = document.createElement('div');
  const trigger = document.createElement('a');
  trigger.dataset.nodeId = String(root.id);
  const row = document.createElement('tr');
  container.querySelector = selector => selector.startsWith('tr') ? row : trigger;
  let revision = '', commits = 0, snapshots = 0;
  replaceForest([entry]);
  const { dispatch } = createApplication({
    snapshot: () => {
      const plan = serializeForest(getEntries(), [], [], {});
      delete plan.exportedAt;
      return JSON.stringify(plan);
    },
    applySettings() {}, render() { commits++; }, persist() {},
  });
  attachSplitToHandlers(container, {
    getNode: id => id === root.id ? root : null,
    getSnapshot: () => {
      snapshots++;
      const json = serializeForest([entry], ['subnet', 'join'], ['subnet', 'join'], {});
      delete json.exportedAt;
      return JSON.stringify({ ...json, revision });
    },
    dispatch,
  });
  const open = (type = 'contextmenu', key = '') => {
    const event = { key, shiftKey: true, target: { closest: () => trigger },
      prevented: false, preventDefault() { this.prevented = true; } };
    container.emit(type, event);
    return event;
  };
  return { document, root, row, trigger, container, open, timers, observers,
    menu: () => document.body.children[0], commits: () => commits, snapshots: () => snapshots,
    changePlan: () => { revision = 'changed'; } };
}

test('all menu previews share one snapshot and selecting a target rechecks the live plan', t => {
  const h = setup(t, '10.0.0.0/19');
  h.root.notes = 'x'.repeat(100 * 1024);
  h.open();
  const options = h.menu().querySelectorAll('.split-to-option');
  assert.equal(options.length, 11);
  assert.equal(options.at(-1).getAttribute('aria-disabled'), 'true');
  assert.equal(h.snapshots(), 1);
  h.changePlan();
  options[0].click();
  assert.equal(h.snapshots(), 2);
  assert.equal(h.commits(), 0);
});

test('Split To applies a batch once and focuses its first resulting row', t => {
  const h = setup(t);
  assert.equal(h.open().prevented, true);
  const menu = h.menu();
  assert.equal(menu.getAttribute('role'), 'dialog');
  const options = menu.querySelectorAll('.split-to-option');
  assert.deepEqual(options.map(option => option.dataset.targetPrefix), [29, 30]);
  options[1].click();
  assert.equal(getLeaves(h.root).length, 4);
  assert.equal(h.commits(), 1);
  assert.equal(h.document.activeElement, h.row);
  assert.equal(h.observers[0].disconnected, true);
});

for (const key of ['ContextMenu', 'F10']) {
  test(`${key} opens Split To from the existing prefix link`, t => {
    const h = setup(t);
    assert.equal(h.open('keydown', key).prevented, true);
    assert.ok(h.menu());
  });
}

for (const cidr of ['192.0.2.0/30', '2001:db8::/64']) {
  test(`${cidr} leaves context access to the browser`, t => {
    const h = setup(t, cidr);
    assert.equal(h.open().prevented, false);
    assert.equal(h.menu(), undefined);
  });
}

test('arrow and boundary keys move focus; unrelated keys retain native behavior', t => {
  const h = setup(t);
  h.open();
  const menu = h.menu(), options = menu.querySelectorAll('.split-to-option');
  for (const [key, index] of [['End', 1], ['ArrowDown', 0], ['ArrowUp', 1], ['Home', 0]]) {
    let prevented = false;
    menu.emit('keydown', { key, preventDefault() { prevented = true; }, stopPropagation() {} });
    assert.equal(h.document.activeElement, options[index]);
    assert.equal(prevented, true);
  }
  menu.emit('keydown', { key: 'x', preventDefault: () => assert.fail('unrelated key consumed') });
});

test('a changed plan rejects an already-open proposal without mutation', t => {
  const h = setup(t);
  h.open();
  h.changePlan();
  h.menu().querySelectorAll('button')[0].click();
  assert.equal(h.commits(), 0);
  assert.equal(h.root.children, null);
  assert.equal(h.document.activeElement, h.trigger);
});

test('unavailable targets explain the limit and never apply a split', t => {
  const h = setup(t);
  setNextNodeId(Number.MAX_SAFE_INTEGER);
  h.open();
  const option = h.menu().querySelectorAll('button')[0];
  assert.equal(option.getAttribute('aria-disabled'), 'true');
  assert.match(option.children[0].textContent, /safe node IDs/);
  option.click();
  assert.equal(h.root.children, null);
  assert.equal(h.commits(), 0);
});

test('sequence templates warn that later VLAN assignments may change', t => {
  const h = setup(t, '192.0.2.0/28', '{seq}');
  h.open();
  assert.match(h.menu().querySelector('p').textContent, /uses Sequence VLANs/);
});

test('replacing rendered rows dismisses the menu and releases its observer', t => {
  const h = setup(t);
  h.open();
  h.observers[0].notify();
  assert.equal(h.menu(), undefined);
  assert.equal(h.observers[0].disconnected, true);
});

test('moving focus outside dismisses the menu but moving within it does not', t => {
  const h = setup(t);
  h.open();
  const menu = h.menu();
  h.document.emit('focusin', { target: menu.querySelector('button') });
  assert.equal(menu.isConnected, true);
  h.document.emit('focusin', { target: h.trigger });
  assert.equal(menu.isConnected, false);
});

test('Tab dismisses only after focus actually leaves the popup', t => {
  const h = setup(t);
  h.open();
  const menu = h.menu();
  menu.emit('keydown', { key: 'Tab' });
  h.timers.shift()();
  assert.equal(menu.isConnected, true);
  menu.emit('keydown', { key: 'Tab' });
  h.trigger.focus();
  h.timers.shift()();
  assert.equal(menu.isConnected, false);
});
