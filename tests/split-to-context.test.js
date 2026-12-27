import test from 'node:test';
import assert from 'node:assert/strict';
import { Subnet } from '../src/js/core/subnet.js';
import { buildTreeKeepingIds } from '../src/js/core/splitter.js';
import { renderJoinCells } from '../src/js/views/join-render.js';

// The requested compact grid must retain only the existing prefix action.
function cell(cidr) {
  return renderJoinCells(0,buildTreeKeepingIds(Subnet.parse(cidr)),[[null]],[[false]],1,[null]);
}

test('eligible prefix link provides context access without an extra visible control',()=>{
  const html=cell('192.0.2.0/24');
  assert.equal(html.replace(/<[^>]*>/g,''),'/24');
  assert.doesNotMatch(html,/split-to-trigger|<button/);
  assert.match(html,/class="splitter-divide-link"/);
  assert.match(html,/aria-haspopup="dialog"/);
  assert.match(html,/aria-keyshortcuts="Shift\+F10"/);
});

// Batch eligibility must not change the original terminal/IPv6 binary links.
for(const cidr of ['192.0.2.0/30','192.0.2.0/31','192.0.2.1/32','2001:db8::/64'])test(`${cidr} retains its ordinary prefix without a batch popup control`,()=>{
  const html=cell(cidr);assert.doesNotMatch(html,/split-to-trigger|<button|aria-haspopup/);
  assert.equal(html.replace(/<[^>]*>/g,''),'/' + Subnet.parse(cidr).prefix);
});
