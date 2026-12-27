import { joinNode } from '../src/js/api/commands.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachJoinHandlers } from '../src/js/views/table-events.js';
import { buildTreeKeepingIds, splitNode } from '../src/js/core/splitter.js';
import { Subnet } from '../src/js/core/subnet.js';
import { fakeDocument } from './helpers/fake-dom.js';

// Exercise the actual Join dispatch so ignoring names cannot hide behind a dialog-only test.
test('distinct child names require a choice before Join and Cancel preserves them', () => {
  const previous = globalThis.document;
  const document = globalThis.document = fakeDocument();
  try {
    const root = buildTreeKeepingIds(Subnet.parse('192.168.0.0/24'));
    splitNode(root);
    const [left, right] = root.children;
    left.label = 'Servers'; right.label = 'Clients';
    const container = document.createElement('div');
    let commits = 0;
    attachJoinHandlers(container, () => root, (_id, patch) => { commits++; return joinNode(root, patch); });
    const cell = { dataset: { nodeId: String(root.id) } };
    const event = { target: { closest: () => cell } };
    container.listeners.get('click')(event);
    assert.ok(root.children, 'must not merge before a name choice');
    assert.equal(commits, 0);
    const overlay = document.body.children[0];
    const buttons = overlay.querySelectorAll('button');
    assert.ok(buttons.some(b => b.textContent.includes('Servers')));
    assert.ok(buttons.some(b => b.textContent.includes('Clients')));
    buttons.find(b => b.textContent.includes('Cancel')).click();
    assert.equal(left.label, 'Servers'); assert.equal(right.label, 'Clients');
    container.listeners.get('click')(event);
    const next = document.body.children[0];
    next.querySelectorAll('button').find(b => b.textContent.includes('Servers')).click();
    next.querySelectorAll('button').find(b => b.textContent.includes('Merge')).click();
    assert.equal(root.label, 'Servers');
    assert.equal(root.children, null);
    assert.equal(commits, 1);
  } finally { globalThis.document = previous; }
});

test('one named child and shared child names survive joins without a conflict', () => {
  const previous = globalThis.document;
  const document = globalThis.document = fakeDocument();
  try {
    for (const labels of [['', ''], ['Servers', ''], ['', 'Clients'], ['Same', 'Same']]) {
      const root = buildTreeKeepingIds(Subnet.parse('192.0.2.0/24'));
      splitNode(root);
      root.children.forEach((child, i) => { child.label = labels[i]; });
      const container = document.createElement('div');
      attachJoinHandlers(container, () => root, (_id, patch) => joinNode(root, patch));
      container.listeners.get('click')({ target: { closest: () => ({ dataset: { nodeId: root.id } }) } });
      assert.equal(root.children, null);
      assert.equal(root.label, labels.find(Boolean) || '');
    }
  } finally { globalThis.document = previous; }
});
