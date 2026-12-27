import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeVlan, validateVlanTemplate } from '../src/js/core/vlan-macro.js';
import { Subnet } from '../src/js/core/subnet.js';

// Executable examples keep prose aligned with the grammar users can actually enter.
test('guides teach brace VLAN variables and working column/section controls', () => {
  for (const page of ['about', 'getting-started', 'docs']) {
    const html = readFileSync(new URL(`../src/${page}.html`, import.meta.url), 'utf8');
    assert.doesNotMatch(html, /\$[1-4]/, page);
    assert.doesNotMatch(html, /Drag columns to rearrange|choose "Per-section"/, page);
  }
});

test('documented digit-slicing results match the named one-digit sample', () => {
  const docs = readFileSync(new URL('../src/docs.html', import.meta.url), 'utf8');
  const rows = [...docs.split('<h3>Variables</h3>')[1].split('</table>')[0].matchAll(/<tr><td><code>(\{o[1-4](?:\s+[lr]{1,2})?\})<\/code><\/td><td>[^<]*<\/td><td>([^<]*)<\/td><\/tr>/g)];
  assert.equal(rows.length, 8);
  for (const [, template, result] of rows) {
    assert.equal(validateVlanTemplate(template), null);
    assert.equal(computeVlan(template, Subnet.parse('10.0.5.128/26'), '2', 0).value, parseInt(result, 10), template);
  }
});

test('every stated example and multi-digit slice executes with its documented result', () => {
  const docs = readFileSync(new URL('../src/docs.html', import.meta.url), 'utf8');
  const rows = [...docs.split('<h3>Examples</h3>')[1].split('</table>')[0].matchAll(/<tr><td><code>([^<]+)<\/code><\/td><td>([^<]+)<\/td><td>(\d+)<\/td><\/tr>/g)];
  assert.equal(rows.length, 8);
  for (const [, template, input, result] of rows) {
    const cidr = input.match(/\d+\.\d+\.\d+\.\d+\/\d+/)?.[0] || '10.0.5.128/26';
    const index = Number(input.match(/row (\d+)/)?.[1] || 0);
    assert.equal(validateVlanTemplate(template), null);
    assert.equal(computeVlan(template, Subnet.parse(cidr), '2', index).value, Number(result), template);
  }
  for (const [template, result] of [['{o3 l}', 1], ['{o3 r}', 8], ['{o3 ll}', 12], ['{o3 rr}', 28]]) {
    assert.equal(computeVlan(template, Subnet.parse('10.0.128.0/24'), '2', 0).value, result);
  }
});
