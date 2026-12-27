/*! © 2026 slashwhat. MIT License. */
// p1 is a transport for the durable v3 planner snapshot. Freeze its defaults
// independently of the editor so changing preferences cannot change old links.
import { Subnet } from './subnet.js';
import { IPv4Address } from './ipv4.js';
import { IPv6Address } from './ipv6.js';
import { validateConfig } from './config-validate.js';
import { MAX_CONFIG_BYTES, MAX_CONFIG_NODES } from './config-limits.js';

const maxLength = 8000;
const layout = {
  colOrder: ['subnet','name','desc','notes','vlan','netmask','wildcard','range','usable','ips','hosts','join'],
  visibleCols: ['subnet','name','range','ips','join'],
  cellPad: 3, rowFontSize: 0.875, hdrFontSize: 0.975,
};
const range = { style: 'short', sep: ' to ' };
const defaults = {
  colOrder: layout.colOrder, visibleCols: layout.visibleCols,
  layout: { ...layout, simpleMode: false, advanced: layout },
  rangeDisplay: { range, usable: range }, numberDisplay: { ips: 'locale', hosts: 'locale' },
  notesDisplay: { lines: '1', fontSize: 'normal' }, nameDisplay: { mode: 'manual' },
  colorConfig: { mode: 'sibling', theme: 'Neon', altColors: ['#22D3EE','#F472B6'] },
  vlanDisplay: { template: '', presetName: '' },
};
const section = { collapsed: false, description: '', notes: '', name: '', sectionId: '', vlanTemplate: '' };
const fields = { label: '', separator: '-', description: '', notes: '', color: null };
const header = { app: 'slashwhat', description: 'Subnet configuration exported from slashwhat.net',
  version: 3, vlanMacroVersion: 2 };

// Reject unexpected structure before expanding columns or touching the active plan.
function check(ok) {
  if (!ok) throw Error('Invalid plan link. Ask for a new link or the JSON file.');
}

// Walk only the fixed schema. An explicit zero, false or empty string is a real override.
function settings(values, base, unpack) {
  check(values && typeof values === 'object' && !Array.isArray(values));
  const result = unpack ? structuredClone(base) : {};
  for (const [key, value] of Object.entries(values)) {
    check(Object.hasOwn(base, key));
    const original = base[key];
    if (Array.isArray(original)) {
      check(Array.isArray(value) && value.every(item => typeof item === 'string'));
    } else if (typeof original === 'object') {
      const child = settings(value, original, unpack);
      if (unpack || Object.keys(child).length) result[key] = child;
      continue;
    } else check(typeof value === typeof original);
    if (unpack || JSON.stringify(value) !== JSON.stringify(original)) result[key] = value;
  }
  return result;
}

// Keep every address and ID explicit. Adjacent low bytes compress well even
// when the tree is uneven or node numbers contain gaps after editing.
function bytes(numbers, width) {
  return Array.from({length: width}, (_, i) =>
    numbers.map(n => Number((BigInt(n) >> BigInt(i * 8)) & 255n)));
}

// Omit text columns only when every row matches the p1 default.
function packTree({nodes, forestId, rootCIDR, ...metadata}) {
  const ids = nodes.map(n => n.id);
  const width = Math.ceil(Math.max(...ids).toString(2).length / 8);
  const parents = nodes.filter(n => n.children);
  const subnets = nodes.map(n => Subnet.parse(n.cidr));
  const v4 = subnets[0].isIPv4;
  const text = {};
  for (const [key, blank] of Object.entries(fields)) {
    if (nodes.some(n => n[key] !== blank)) text[key] = nodes.map(n => n[key]);
  }
  return {
    forestId, rootCIDR, metadata: settings(metadata, section, false), text,
    ids: bytes(ids, width), branches: nodes.map(n => n.children ? 1 : 0),
    left: bytes(parents.map(n => n.children[0]), width),
    right: bytes(parents.map(n => n.children[1]), width),
    ips: bytes(subnets.map(s => v4 ? s.network.toNumber() : s.network.toBigInt()), v4 ? 4 : 16),
    prefix: subnets.map(s => s.prefix),
  };
}

// Validate dimensions first so the link cannot drive unbounded allocation.
function numbers(columns, size, width) {
  check(Array.isArray(columns) && columns.length === width);
  for (const row of columns) {
    check(Array.isArray(row) && row.length === size &&
      row.every(b => Number.isInteger(b) && b >= 0 && b <= 255));
  }
  return Array.from({length: size}, (_, i) =>
    columns.reduceRight((n, row) => n * 256n + BigInt(row[i]), 0n));
}

// Reassemble the original ordered child references without inferring a split.
function unpackTree({forestId, rootCIDR, metadata, text, ids, branches, left, right, ips, prefix}) {
  const count = prefix.length;
  check(Number.isSafeInteger(forestId) && forestId >= 0 && typeof rootCIDR === 'string');
  check(Array.isArray(branches) && branches.length === count && branches.every(b => b === 0 || b === 1));
  const parents = branches.filter(Boolean).length;
  check(ids.length >= 1 && ids.length <= 7 && [4,16].includes(ips.length));
  const indices = numbers(ids, count, ids.length).map(Number);
  const first = numbers(left, parents, ids.length).map(Number);
  const second = numbers(right, parents, ids.length).map(Number);
  const addresses = numbers(ips, count, ips.length);
  check(text && typeof text === 'object' && !Array.isArray(text));
  for (const [key, row] of Object.entries(text)) {
    check(Object.hasOwn(fields, key) && Array.isArray(row) && row.length === count &&
      row.every(s => typeof s === 'string' || (key === 'color' && s === null)));
  }
  let j = 0;
  const nodes = indices.map((id, i) => {
    const address = ips.length === 4 ? new IPv4Address(Number(addresses[i])) : new IPv6Address(addresses[i]);
    check(Number.isInteger(prefix[i]) && prefix[i] >= 0 && prefix[i] <= ips.length * 8);
    const node = { id, cidr: address.toString() + '/' + prefix[i], ...fields,
      children: branches[i] ? [first[j], second[j++]] : null };
    for (const key of Object.keys(text)) node[key] = text[key][i];
    return node;
  });
  check(nodes[0].cidr === rootCIDR);
  return {forestId, rootCIDR, ...settings(metadata, section, true), nodes};
}

// Bound the stream as it expands, before parsing any untrusted JSON.
async function transform(input, Stream, limit) {
  if (!Stream) throw Object.assign(Error('Gzip unavailable. Use a saved JSON file.'), {code:'UNSUPPORTED'});
  const reader = new Blob([input]).stream().pipeThrough(new Stream('gzip')).getReader();
  const parts = [];
  let size = 0;
  while (true) {
    const {done,value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw Object.assign(Error('Plan too large for a link. Use Save to share JSON.'), {code:'CAPACITY'});
    }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

// URL-safe characters keep the fragment intact across chat and email clients.
function base64(data) {
  return btoa(String.fromCharCode(...data)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
}

// Share only the live plan, without the current query string, history or a download.
export async function createMagicLink(plan, origin) {
  const {trees, app, description, version, vlanMacroVersion, ...values} = plan;
  if (!trees.length) throw Object.assign(Error('Add a subnet before sharing.'), {code:'EMPTY'});
  const data = JSON.stringify({settings: settings(values, defaults, false), trees: trees.map(packTree)});
  const start = origin + '/#p1=';
  const limit = Math.floor((maxLength - start.length) * 3 / 4);
  const url = start + base64(await transform(data, globalThis.CompressionStream, limit));
  return {url, ...(url.length > 2000 && {warning:'Long link. Some apps may truncate it. Save JSON as a backup.'})};
}

// Decode in isolation. Only the normal Load transaction may change the forest.
export async function readMagicLink(hash) {
  check(hash.length <= maxLength && /^#p1=[A-Za-z0-9_-]+$/.test(hash));
  const raw = hash.slice(4);
  const data = Uint8Array.from(atob(raw.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
  check(base64(data) === raw);
  const bytes = await transform(data, globalThis.DecompressionStream, MAX_CONFIG_BYTES);
  const input = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  check(Array.isArray(input.trees) && input.trees.length <= MAX_CONFIG_NODES);
  let count = 0;
  for (const tree of input.trees) {
    check(Array.isArray(tree.prefix) && tree.prefix.length > 0);
    count += tree.prefix.length;
    check(count <= MAX_CONFIG_NODES);
  }
  const plan = {...header, ...settings(input.settings, defaults, true), trees: input.trees.map(unpackTree)};
  check(!validateConfig(plan));
  return plan;
}
