// Regressions for behaviour bugs found by the November 2026 code-base audit.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Subnet } from '../src/js/core/subnet.js';
import { parseSubnetInput } from '../src/js/core/parse.js';
import { buildTreeKeepingIds, splitNode } from '../src/js/core/splitter.js';
import { initNodeName, initChildNames } from '../src/js/core/naming.js';
import { subnetTooltip } from '../src/js/views/warning-badges.js';
import { renderCellContent } from '../src/js/views/table-render.js';

describe('special-use classification', () => {
  it('reserved Class E space is not reported as public', () => {
    assert.equal(subnetTooltip(Subnet.parse('240.0.0.0/4')), 'Reserved (Class E) \u2014 RFC1112');
    assert.match(subnetTooltip(Subnet.parse('250.1.0.0/16')), /Reserved \(Class E\)/);
  });

  it('newer IPv6 registry entries are recognised', () => {
    assert.match(subnetTooltip(Subnet.parse('3fff:1::/32')), /Documentation \u2014 RFC9637/);
    assert.match(subnetTooltip(Subnet.parse('100::/64')), /Discard-Only/);
  });

  it('a block that swallows a private range says so instead of "Public"', () => {
    const tip = subnetTooltip(Subnet.parse('10.0.0.0/7'));
    assert.equal(tip, 'Includes special-use space:\nPrivate-Use (Class A) \u2014 RFC1918 (10.0.0.0/8)');
  });

  it('a block containing many ranges lists a few and counts the rest', () => {
    const lines = subnetTooltip(Subnet.parse('0.0.0.0/0')).split('\n');
    assert.equal(lines.length, 6);
    assert.match(lines[5], /^\u2026and \d+ more$/);
  });

  it('getContainedRFCInfo excludes ranges that contain the subnet and other families', () => {
    assert.deepEqual(Subnet.parse('10.0.0.0/8').getContainedRFCInfo(), []);
    assert.ok(Subnet.parse('::/0').getContainedRFCInfo().every(rfc => rfc.cidr.includes(':')));
  });

  it('ordinary space is still public', () => {
    assert.equal(subnetTooltip(Subnet.parse('8.8.8.0/24')), 'Public (Class A)');
    assert.equal(subnetTooltip(Subnet.parse('2600::/32')), 'Public');
  });
});

describe('space-separated prefix input', () => {
  it('accepts a bare prefix length after an IPv4 address', () => {
    assert.deepEqual(parseSubnetInput('10.0.0.0 24'), { addr: '10.0.0.0', prefix: 24 });
  });

  it('still accepts a dotted mask and rejects junk', () => {
    assert.deepEqual(parseSubnetInput('10.0.0.0 255.0.0.0'), { addr: '10.0.0.0', prefix: 8 });
    assert.throws(() => parseSubnetInput('10.0.0.0 abc'), /Invalid prefix/);
    assert.throws(() => parseSubnetInput('2001:db8:: 255.255.0.0'), /Invalid prefix/);
  });
});

describe('IPv6 usable range', () => {
  it('range size matches the usable host count', () => {
    const subnet = Subnet.parse('2001:db8::/126');
    const size = subnet.lastHost.toBigInt() - subnet.firstHost.toBigInt() + 1n;
    assert.equal(size, subnet.usableHosts);
  });
});

describe('automatic-mode name cell', () => {
  const ds = { nameDisplay: { mode: 'automatic' } };
  // Collect [classes, node id] for every clickable name target in a cell.
  const targets = html => [...html.matchAll(/class="(name-[a-z -]+)" data-node-id="(\d+)"/g)]
    .map(match => [match[1], Number(match[2])]);

  function namedRootWithChildren() {
    const root = buildTreeKeepingIds(Subnet.parse('10.0.0.0/8'));
    initNodeName(root);
    root.label = 'DC1';
    splitNode(root);
    initChildNames(root, true);
    return root;
  }

  it('a cleared leaf segment keeps a click target of its own', () => {
    const root = namedRootWithChildren();
    const leaf = root.children[0];
    leaf.label = '';
    assert.deepEqual(targets(renderCellContent('name', leaf, '#fff', ds)), [
      ['name-segment name-prefix', root.id],
      ['name-separator', leaf.id],
      ['name-segment name-placeholder', leaf.id],
    ]);
  });

  it('a named leaf renders as before', () => {
    const root = namedRootWithChildren();
    const leaf = root.children[1];
    leaf.separator = ' ';
    const html = renderCellContent('name', leaf, '#fff', ds);
    assert.deepEqual(targets(html), [
      ['name-segment name-prefix', root.id],
      ['name-separator', leaf.id],
      ['name-segment name-leaf', leaf.id],
    ]);
    assert.ok(html.includes('&nbsp;'));
  });
});

describe('unreadable autosave', () => {
  // Minimal storage and toast surface; parsing, hashing and fallback stay real.
  async function withStorage(t, initial, run) {
    const { autoSave, readAutosave } = await import('../src/js/views/config-io.js');
    const { initToast } = await import('../src/js/ui/toast.js');
    const { fakeDocument } = await import('./helpers/fake-dom.js');
    const previous = { localStorage: globalThis.localStorage, document: globalThis.document,
      setTimeout: globalThis.setTimeout };
    t.after(() => Object.assign(globalThis, previous));
    const storage = new Map(Object.entries(initial));
    globalThis.localStorage = {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key),
    };
    // Toast dismissal timers would otherwise hold the test process open.
    globalThis.setTimeout = () => 0;
    const document = globalThis.document = fakeDocument();
    const container = document.createElement('div');
    document.getElementById = () => container;
    initToast();
    const toasts = { get textContent() { return container.children.map(toast => toast.innerHTML).join('\n'); } };
    return run({ storage, toasts, autoSave, readAutosave });
  }

  const columns = ['subnet', 'name', 'join'];
  function oneEntry() {
    const tree = buildTreeKeepingIds(Subnet.parse('10.0.0.0/24'));
    initNodeName(tree);
    return [{ id: 0, tree, collapsed: false }];
  }

  it('survives the next autosave, as the message promises', async t => {
    await withStorage(t, { 'slashwhat-autosave': '{"app":"slashwhat" TRUNCATED' }, h => {
      let baseline = null;
      assert.equal(h.readAutosave(raw => { baseline = raw; }), null);
      assert.equal(baseline, h.storage.get('slashwhat-autosave'));
      assert.match(h.toasts.textContent, /kept in browser storage as .*slashwhat-autosave-corrupt/);
      assert.equal(h.autoSave(oneEntry(), columns, columns, {}).saved, true);
      assert.equal(h.storage.get('slashwhat-autosave-corrupt'), '{"app":"slashwhat" TRUNCATED');
      assert.ok(h.readAutosave().json.trees.length === 1);
    });
  });

  it('makes no promise when the copy cannot be written', async t => {
    await withStorage(t, { 'slashwhat-autosave': '{broken' }, h => {
      localStorage.setItem = () => { throw new DOMException('Blocked', 'SecurityError'); };
      assert.equal(h.readAutosave(), null);
      assert.match(h.toasts.textContent, /Autosave could not be loaded\./);
      assert.doesNotMatch(h.toasts.textContent, /kept in browser storage/);
    });
  });

  it('returns the backup with its exact stored text when the latest save is corrupt', async t => {
    await withStorage(t, {}, h => {
      h.autoSave(oneEntry(), columns, columns, {});
      const good = h.storage.get('slashwhat-autosave');
      h.storage.set('slashwhat-autosave-prev', good);
      h.storage.set('slashwhat-autosave', good.slice(0, 40));
      let baseline = null;
      const saved = h.readAutosave(raw => { baseline = raw; });
      assert.equal(baseline, good.slice(0, 40));
      assert.equal(saved.raw, good);
      assert.match(h.toasts.textContent, /Recovered the previous autosave/);
    });
  });
});
