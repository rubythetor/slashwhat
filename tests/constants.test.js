import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RFC_RANGES,
  CLASS_RANGES,
} from '../src/js/core/constants.js';

describe('RFC_RANGES', () => {
  it('is a non-empty array', () => {
    assert.ok(Array.isArray(RFC_RANGES));
    assert.ok(RFC_RANGES.length > 0);
  });

  it('each entry has name, cidr, description strings', () => {
    for (const r of RFC_RANGES) {
      assert.equal(typeof r.name, 'string');
      assert.equal(typeof r.cidr, 'string');
      assert.equal(typeof r.description, 'string');
    }
  });

  it('contains RFC1918 10.0.0.0/8', () => {
    const found = RFC_RANGES.find(r => r.cidr === '10.0.0.0/8');
    assert.ok(found);
    assert.equal(found.name, 'RFC1918');
    assert.match(found.description, /Private/);
  });

  it('contains loopback 127.0.0.0/8', () => {
    const found = RFC_RANGES.find(r => r.cidr === '127.0.0.0/8');
    assert.ok(found);
  });

  it('contains IPv6 entries', () => {
    const v6 = RFC_RANGES.filter(r => r.cidr.includes(':'));
    assert.ok(v6.length > 0);
  });
});

describe('CLASS_RANGES', () => {
  it('has 5 entries (A through E)', () => assert.equal(CLASS_RANGES.length, 5));

  it('Class A starts at 0', () => {
    const a = CLASS_RANGES.find(c => c.class === 'A');
    assert.ok(a);
    assert.equal(a.start, 0);
  });

  it('Class E ends at 0xFFFFFFFF', () => {
    const e = CLASS_RANGES.find(c => c.class === 'E');
    assert.ok(e);
    assert.equal(e.end, 0xFFFFFFFF);
  });

  it('each entry has class, range, defaultPrefix, start, end', () => {
    for (const c of CLASS_RANGES) {
      assert.equal(typeof c.class, 'string');
      assert.equal(typeof c.range, 'string');
      assert.equal(typeof c.start, 'number');
      assert.equal(typeof c.end, 'number');
    }
  });

  it('classes D and E have null defaultPrefix', () => {
    const d = CLASS_RANGES.find(c => c.class === 'D');
    const e = CLASS_RANGES.find(c => c.class === 'E');
    assert.equal(d.defaultPrefix, null);
    assert.equal(e.defaultPrefix, null);
  });
});

describe('RFC_RANGES citations (audit regression)', () => {
  // These names are shown to users in warning tooltips, so a wrong RFC
  // number sends an engineer to an unrelated document.
  const expected = {
    '192.88.99.0/24': 'RFC3068', // 6to4 relay anycast (deprecated by RFC 7526)
    '::ffff:0:0/96': 'RFC4291',  // IPv4-mapped IPv6 address
    '2002::/16': 'RFC3056',      // 6to4
  };
  for (const [cidr, name] of Object.entries(expected)) {
    it(`${cidr} cites ${name}`, () => {
      assert.equal(RFC_RANGES.find(r => r.cidr === cidr).name, name);
    });
  }
});
