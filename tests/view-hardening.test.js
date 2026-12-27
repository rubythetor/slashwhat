import { joinNode } from '../src/js/api/commands.js';
// Regressions from the whole-codebase audit: each test pins a view-layer
// defect that had no coverage, so the fix cannot quietly regress.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml } from '../src/js/ui/html-utils.js';
import { buildCsv } from '../src/js/views/csv-export.js';
import { canHideColumn } from '../src/js/views/column-controls.js';
import { isTypingElsewhere } from '../src/js/views/hero-animation-utils.js';
import { autoSave } from '../src/js/views/config-io.js';
import { attachJoinHandlers } from '../src/js/views/table-events.js';
import { renderTreeHeader } from '../src/js/views/tree-rows.js';
import { buildTreeKeepingIds, splitNode } from '../src/js/core/splitter.js';
import { initNodeName } from '../src/js/core/naming.js';
import { Subnet } from '../src/js/core/subnet.js';
import { fakeDocument } from './helpers/fake-dom.js';

function entryFor(cidr, id = 0) {
  const tree = buildTreeKeepingIds(Subnet.parse(cidr));
  initNodeName(tree);
  return { id, tree, collapsed: false, name: '', sectionId: '', description: '', notes: '' };
}

const CSV_DS = { rangeDisplay: {}, numberDisplay: {}, nameDisplay: { mode: 'manual' }, vlanDisplay: { template: '' } };

function csvRow(description) {
  const entry = entryFor('10.0.0.0/24');
  entry.tree.description = description;
  const csv = buildCsv([entry], [entry.tree], ['subnet', 'desc'], new Set(['subnet', 'desc']), CSV_DS);
  return csv.slice(csv.indexOf('\n') + 1);
}

describe('escapeHtml', () => {
  it('escapes single quotes so a single-quoted attribute stays safe', () => {
    assert.equal(escapeHtml("x' onclick='y"), 'x&#39; onclick=&#39;y');
  });
});

describe('CSV escaping', () => {
  // In locales where ";" is the list separator the unquoted field splits
  // and the text after it becomes a live formula cell.
  it('quotes semicolons', () => {
    assert.equal(csvRow('foo;=1+1'), '10.0.0.0/24,"foo;=1+1"');
  });

  it('quotes tabs and bare carriage returns', () => {
    assert.equal(csvRow('a\tb'), '10.0.0.0/24,"a\tb"');
    assert.equal(csvRow('a\rb'), '10.0.0.0/24,"a\rb"');
  });

  it('neutralizes a formula hidden behind leading whitespace', () => {
    assert.equal(csvRow(' =1+1'), "10.0.0.0/24,' =1+1");
  });

  it('leaves ordinary text untouched', () => {
    assert.equal(csvRow('Core switches'), '10.0.0.0/24,Core switches');
  });
});

describe('canHideColumn', () => {
  it('never hides the structural join column', () => {
    assert.equal(canHideColumn('join', new Set(['subnet', 'join'])), false);
  });

  // A loaded file may omit join, so the last remaining column must stay or
  // the section header has nothing to render into.
  it('refuses to hide the last visible column', () => {
    assert.equal(canHideColumn('subnet', new Set(['subnet'])), false);
  });

  it('allows hiding when another column remains', () => {
    assert.equal(canHideColumn('name', new Set(['subnet', 'name'])), true);
  });

  it('ignores missing or already hidden columns', () => {
    assert.equal(canHideColumn(undefined, new Set(['subnet', 'name'])), false);
    assert.equal(canHideColumn('range', new Set(['subnet', 'name'])), false);
  });
});

describe('tree header with no visible columns', () => {
  it('renders without throwing', () => {
    const entry = entryFor('10.0.0.0/24');
    assert.doesNotThrow(() => renderTreeHeader(entry, [], new Set(), 0, true, true, CSV_DS));
  });
});

describe('hero "type anywhere" key filter', () => {
  const on = selectorHit => ({ closest: sel => (selectorHit(sel) ? {} : null) });
  const button = on(sel => sel.includes('button'));
  const textarea = on(sel => sel.includes('textarea'));
  const body = on(() => false);

  it('leaves Space alone on a focused button so it still activates', () => {
    assert.equal(isTypingElsewhere({ key: ' ', target: button }), true);
  });

  it('still lets a printable key on a button start the hero input', () => {
    assert.equal(isTypingElsewhere({ key: '1', target: button }), false);
  });

  it('never steals keys from another text field', () => {
    assert.equal(isTypingElsewhere({ key: '1', target: textarea }), true);
  });

  it('accepts keys typed on the page background', () => {
    assert.equal(isTypingElsewhere({ key: '1', target: body }), false);
    assert.equal(isTypingElsewhere({ key: '1', target: null }), false);
  });
});

describe('autosave under a tight storage quota', () => {
  // Storage with a character budget, like a real browser quota.
  function quotaStorage(limit) {
    const data = new Map();
    const used = (skip) => [...data].reduce((n, [k, v]) => n + (k === skip ? 0 : k.length + v.length), 0);
    return {
      data,
      getItem: k => (data.has(k) ? data.get(k) : null),
      removeItem: k => { data.delete(k); },
      setItem(k, v) {
        if (used(k) + k.length + v.length > limit) throw new Error('QuotaExceededError');
        data.set(k, v);
      },
    };
  }

  // The backup of the previous save used to be written first inside the
  // same try block, so once two copies no longer fit, the live plan was
  // never written even though it fit on its own.
  it('drops the backup rather than failing to save the current plan', () => {
    const previous = globalThis.localStorage;
    try {
      const entry = entryFor('10.0.0.0/24');
      entry.tree.notes = 'x'.repeat(5000);
      const probe = globalThis.localStorage = quotaStorage(Infinity);
      autoSave([entry], ['subnet', 'join'], new Set(['subnet', 'join']), {});
      const oneCopy = probe.data.get('slashwhat-autosave').length;

      const storage = globalThis.localStorage = quotaStorage(Math.floor(oneCopy * 1.5));
      assert.equal(autoSave([entry], ['subnet', 'join'], new Set(['subnet', 'join']), {}).saved, true);
      entry.tree.description = 'edited after first save';
      const second = autoSave([entry], ['subnet', 'join'], new Set(['subnet', 'join']), {});
      assert.equal(second.saved, true);
      assert.match(storage.data.get('slashwhat-autosave'), /edited after first save/);
      assert.equal(storage.data.has('slashwhat-autosave-prev'), false);
    } finally { globalThis.localStorage = previous; }
  });
});

describe('join after the forest was replaced under an open dialog', () => {
  // Undo while the conflict dialog is open swaps every node object. The
  // merge must act on the live tree, not on the nodes the dialog captured.
  it('merges the live nodes, not the captured ones', () => {
    const previous = globalThis.document;
    const document = globalThis.document = fakeDocument();
    try {
      const build = () => {
        const root = buildTreeKeepingIds(Subnet.parse('192.168.0.0/24'));
        initNodeName(root);
        splitNode(root);
        root.children[0].description = 'left'; root.children[1].description = 'right';
        return root;
      };
      let live = build();
      const stale = live;
      const container = document.createElement('div');
      attachJoinHandlers(container, () => live, (_id, patch) => joinNode(live, patch));
      const cell = { dataset: { nodeId: String(live.id) } };
      container.listeners.get('click')({ target: { closest: () => cell } });
      live = build();
      // Actual history restoration preserves IDs even though all objects are new.
      live.id = stale.id;
      live.children.forEach((child, index) => { child.id = stale.children[index].id; });
      const overlay = document.body.children[0];
      overlay.querySelectorAll('button').find(b => b.textContent.includes('Merge')).click();
      assert.equal(live.children, null, 'the live tree must be merged');
      assert.ok(stale.children, 'the orphaned tree must be left alone');
    } finally { globalThis.document = previous; }
  });
});
