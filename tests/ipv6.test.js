import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { IPv6Address } from '../src/js/core/ipv6.js';

const MAX_IPV6 = (1n << 128n) - 1n;

describe('IPv6Address constructor — string', () => {
  it('parses full form', () => {
    const a = new IPv6Address('2001:0db8:0000:0000:0000:0000:0000:0001');
    assert.equal(a.toBigInt(), 0x20010db8000000000000000000000001n);
  });
  it('parses compressed ::1', () => {
    const a = new IPv6Address('::1');
    assert.equal(a.toBigInt(), 1n);
  });
  it('parses :: (all zeros)', () => {
    const a = new IPv6Address('::');
    assert.equal(a.toBigInt(), 0n);
  });
  it('parses fe80::1', () => {
    const a = new IPv6Address('fe80::1');
    assert.equal(a.toBigInt(), 0xfe800000000000000000000000000001n);
  });
  it('trims whitespace', () => {
    assert.equal(new IPv6Address('  ::1  ').toBigInt(), 1n);
  });
});

describe('IPv6Address constructor — BigInt', () => {
  it('accepts 0n', () => {
    assert.equal(new IPv6Address(0n).toBigInt(), 0n);
  });
  it('accepts MAX_IPV6', () => {
    assert.equal(new IPv6Address(MAX_IPV6).toBigInt(), MAX_IPV6);
  });
  it('rejects negative BigInt', () => {
    assert.throws(() => new IPv6Address(-1n), RangeError);
  });
  it('rejects BigInt > MAX', () => {
    assert.throws(() => new IPv6Address(MAX_IPV6 + 1n), RangeError);
  });
});

describe('IPv6Address constructor — errors', () => {
  it('rejects wrong type (number)', () => {
    assert.throws(() => new IPv6Address(42), TypeError);
  });
  it('rejects wrong type (null)', () => {
    assert.throws(() => new IPv6Address(null), TypeError);
  });
});

describe('IPv6Address — mixed notation', () => {
  it('parses ::ffff:192.168.1.1', () => {
    const a = new IPv6Address('::ffff:192.168.1.1');
    assert.equal(a.toBigInt(), 0xffffc0a80101n);
  });
  it('parses ::ffff:10.0.0.1', () => {
    const a = new IPv6Address('::ffff:10.0.0.1');
    assert.equal(a.toBigInt(), 0xffff0a000001n);
  });
  it('rejects invalid mixed notation', () => {
    assert.throws(() => new IPv6Address('::ffff:999.0.0.1'), SyntaxError);
  });
});

describe('IPv6Address — :: expansion errors', () => {
  it('rejects multiple ::', () => {
    assert.throws(() => new IPv6Address('::1::2'), SyntaxError);
  });
  it('rejects wrong group count', () => {
    assert.throws(() => new IPv6Address('1:2:3:4:5:6:7'), SyntaxError);
  });
  it('rejects too many groups with ::', () => {
    assert.throws(() => new IPv6Address('1:2:3:4:5:6:7:8::9'), SyntaxError);
  });
});

describe('IPv6Address — group validation', () => {
  it('rejects invalid hex group', () => {
    assert.throws(() => new IPv6Address('gggg::1'), SyntaxError);
  });
  it('rejects group > 4 hex chars', () => {
    assert.throws(() => new IPv6Address('12345::1'), SyntaxError);
  });
  it('rejects empty group in full form', () => {
    assert.throws(() => new IPv6Address('1:2:3:4:5:6:7:'), SyntaxError);
  });
});

describe('IPv6Address.toGroups', () => {
  it('returns 8-element array', () => {
    const groups = new IPv6Address('::1').toGroups();
    assert.equal(groups.length, 8);
    assert.equal(groups[7], 1);
    assert.equal(groups[0], 0);
  });
  it('parses full address correctly', () => {
    const groups = new IPv6Address('2001:db8:0:0:0:0:0:1').toGroups();
    assert.equal(groups[0], 0x2001);
    assert.equal(groups[1], 0x0db8);
    assert.equal(groups[7], 1);
  });
});

describe('IPv6Address.toString — RFC 5952 compression', () => {
  it('compresses longest zero run', () => {
    assert.equal(new IPv6Address('2001:db8:0:0:0:0:0:1').toString(), '2001:db8::1');
  });
  it('picks leftmost run on tie', () => {
    // 2001:0:0:1:0:0:0:1 — right run (3 zeros) is longer
    const a = new IPv6Address('2001:0:0:1:0:0:0:1');
    assert.equal(a.toString(), '2001:0:0:1::1');
  });
  it('does not compress single zero group', () => {
    const a = new IPv6Address('2001:db8:0:1:0:1:0:1');
    assert.equal(a.toString(), '2001:db8:0:1:0:1:0:1');
  });
  it('all zeros compresses to ::', () => {
    assert.equal(new IPv6Address('::').toString(), '::');
  });
});

describe('IPv6Address — strict "::" and embedded IPv4 (audit regressions)', () => {
  // RFC 4291: "::" stands for one or more zero groups, so it cannot appear
  // alongside eight explicit groups. Accepting it let non-canonical text
  // through both the input box and loaded configs.
  for (const bad of ['1:2:3:4:5:6:7:8::', '::1:2:3:4:5:6:7:8', '1:2:3:4::5:6:7:8']) {
    it(`rejects "${bad}" (:: compressing zero groups)`, () => {
      assert.throws(() => new IPv6Address(bad), SyntaxError);
    });
  }

  it('still accepts :: standing for exactly one group', () => {
    assert.equal(new IPv6Address('1:2:3:4::6:7:8').toString(), '1:2:3:4:0:6:7:8');
  });

  // The IPv4 parser rejects leading zeros to avoid octal ambiguity; the
  // embedded form must agree or the same address is valid in one notation only.
  it('rejects leading zeros in an embedded IPv4 tail', () => {
    assert.throws(() => new IPv6Address('::ffff:01.02.03.004'), SyntaxError);
  });

  it('still accepts a canonical embedded IPv4 tail', () => {
    assert.equal(new IPv6Address('::ffff:1.2.3.4').toString(), '::ffff:102:304');
  });
});
