import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CONFIG_NODES, MAX_CONFIG_BYTES, configCapacityError, encodeConfig } from '../src/js/core/config-limits.js';

test('node capacity is shared, inclusive, and counts the entire forest', () => {
  assert.equal(configCapacityError({ trees: [{ nodes: Array(MAX_CONFIG_NODES).fill(0) }] }), null);
  assert.match(configCapacityError({ trees: [{ nodes: Array(MAX_CONFIG_NODES).fill(0) }, { nodes: [0] }] }), /nodes/);
  assert.equal(configCapacityError({}), null);
  assert.equal(configCapacityError({ trees: [null, {}] }), null);
});

test('capacity measures actual pretty-printed UTF-8 bytes and reserves the saved timestamp', () => {
  const config = { trees: [], notes: '' };
  const overhead = Buffer.byteLength(encodeConfig(config));
  config.notes = 'x'.repeat(MAX_CONFIG_BYTES - overhead);
  assert.equal(Buffer.byteLength(encodeConfig(config)), MAX_CONFIG_BYTES);
  config.notes += 'x';
  assert.match(configCapacityError(config), /8 MiB/);
  assert.throws(() => encodeConfig(config), RangeError);
  config.notes = '🛰️'.repeat(Math.ceil(MAX_CONFIG_BYTES / 7));
  assert.match(configCapacityError(config), /8 MiB/);
});

test('file encoding strips runtime-only history and preserves explicit timestamps', () => {
  const json = JSON.parse(encodeConfig({ trees: [], exportedAt: 'date', _runtimeLayout: { huge: 'x'.repeat(MAX_CONFIG_BYTES) } }));
  assert.equal(json.exportedAt, 'date');
  assert.equal('_runtimeLayout' in json, false);
});
