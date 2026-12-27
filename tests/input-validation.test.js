import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applySubnetValidation } from '../src/js/views/input-validation.js';
import { renderInputRow, renderEmptyState } from '../src/js/views/table-render.js';
import { fakeDocument } from './helpers/fake-dom.js';

test('subnet inputs have persistent accessible labels', () => {
  assert.match(renderInputRow(['subnet', 'join'], new Set(['subnet', 'join']), 1), /class="forest-input"[^>]*aria-label="Add subnet"/);
  assert.match(renderEmptyState(), /class="hero-input"[^>]*aria-label="Add subnet"/);
});

// Rejection must explain the error while keeping the exact draft and focus available.
test('invalid CIDRs have associated text and successful correction clears the error', () => {
  const previous = globalThis.document;
  const document = globalThis.document = fakeDocument();
  try {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    for (const value of ['999.999.999.999/99', '192.0.2.0/99', '2001:::broken/64', '']) {
      input.value = value;
      applySubnetValidation(input, true);
      assert.equal(input.value, value);
      assert.equal(input.getAttribute('aria-invalid'), 'true');
      assert.ok(input.getAttribute('aria-describedby'));
      assert.ok(document.body.children.some(el => /CIDR|subnet|address|prefix|IPv/i.test(el.textContent)));
      assert.equal(document.activeElement, input);
    }
    for (const value of ['192.0.2.0/24', '2001:db8::/126']) {
      input.value = value;
      applySubnetValidation(input, true);
      assert.equal(input.getAttribute('aria-invalid'), 'false');
    }
  } finally { globalThis.document = previous; }
});
