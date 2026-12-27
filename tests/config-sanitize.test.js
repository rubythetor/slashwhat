import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeRangeDisplay, sanitizeNumberDisplay, sanitizeNotesDisplay,
  sanitizeColorConfig, sanitizeNameDisplay, sanitizeVlanDisplay,
} from '../src/js/core/config-sanitize.js';
import { DEFAULT_COLOR_CONFIG } from '../src/js/core/color-themes.js';

// Every sanitizer must survive the junk a hand-edited file can contain.
const JUNK = [undefined, null, 0, 'text', [], true];

describe('config-sanitize', () => {
  it('range display keeps supported values per column and defaults the rest', () => {
    assert.deepEqual(
      sanitizeRangeDisplay({ range: { style: 'dots', sep: ':' }, usable: { style: '<b>', sep: 'x' } }),
      { range: { style: 'dots', sep: ':' }, usable: { style: 'short', sep: ' to ' } },
    );
    for (const junk of JUNK) {
      assert.deepEqual(sanitizeRangeDisplay(junk),
        { range: { style: 'short', sep: ' to ' }, usable: { style: 'short', sep: ' to ' } });
    }
  });

  it('number display accepts each known format independently', () => {
    assert.deepEqual(sanitizeNumberDisplay({ ips: 'si', hosts: 'bogus' }), { ips: 'si', hosts: 'locale' });
    for (const junk of JUNK) assert.deepEqual(sanitizeNumberDisplay(junk), { ips: 'locale', hosts: 'locale' });
  });

  it('notes display rejects numeric line counts that are not the stored strings', () => {
    assert.deepEqual(sanitizeNotesDisplay({ lines: 'all', fontSize: 'smallest' }), { lines: 'all', fontSize: 'smallest' });
    assert.deepEqual(sanitizeNotesDisplay({ lines: 2, fontSize: 'huge' }), { lines: '1', fontSize: 'normal' });
  });

  it('color config falls back for unknown modes, themes and inherited names', () => {
    assert.deepEqual(sanitizeColorConfig({ mode: 'zebra', theme: 'Ocean', altColors: ['#000000', '#FFFFFF'] }),
      { mode: 'zebra', theme: 'Ocean', altColors: ['#000000', '#FFFFFF'] });
    const fallback = sanitizeColorConfig({ mode: 'rainbow', theme: 'constructor', altColors: ['#000', '#FFFFFF'] });
    assert.deepEqual(fallback, { ...DEFAULT_COLOR_CONFIG });
  });

  it('alternating colors must be exactly two hex strings and are copied', () => {
    for (const bad of [['#000000'], ['#000000', '#FFFFFF', '#111111'], ['red', '#FFFFFF'], [1, 2], 'x']) {
      assert.deepEqual(sanitizeColorConfig({ altColors: bad }).altColors, DEFAULT_COLOR_CONFIG.altColors);
    }
    const supplied = ['#123456', '#abcdef'];
    const result = sanitizeColorConfig({ altColors: supplied }).altColors;
    assert.deepEqual(result, supplied);
    assert.notEqual(result, supplied);
    assert.notEqual(sanitizeColorConfig({}).altColors, DEFAULT_COLOR_CONFIG.altColors);
  });

  it('name display defaults to manual', () => {
    assert.deepEqual(sanitizeNameDisplay({ mode: 'automatic' }), { mode: 'automatic' });
    for (const junk of [...JUNK, { mode: 'auto' }]) assert.deepEqual(sanitizeNameDisplay(junk), { mode: 'manual' });
  });

  it('vlan display trims the template and drops a non-string preset name', () => {
    assert.deepEqual(sanitizeVlanDisplay({ template: '  {o3} ', presetName: 'Third Octet' }),
      { template: '{o3}', presetName: 'Third Octet' });
    assert.deepEqual(sanitizeVlanDisplay({ template: 7, presetName: 7 }), { template: '', presetName: '' });
    for (const junk of JUNK) assert.deepEqual(sanitizeVlanDisplay(junk), { template: '', presetName: '' });
  });
});
