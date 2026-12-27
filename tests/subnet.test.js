import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Subnet } from '../src/js/core/subnet.js';
import { IPv4Address } from '../src/js/core/ipv4.js';
import { IPv6Address } from '../src/js/core/ipv6.js';

// A failed split must be explicit; an empty result would lose the whole range.
it('split rejects non-integer targets for both address families', () => {
  for (const cidr of ['10.0.0.0/24', '2001:db8::/124']) {
    const subnet = Subnet.parse(cidr);
    for (const target of [NaN, undefined, null, '26', '126', 26.5, Infinity]) {
      assert.throws(() => subnet.split(target), RangeError, `${cidr}: ${String(target)}`);
    }
  }
});

// BigInt division gives an independent oracle for every prefix, including
// unsigned IPv4 rollover and IPv6 boundaries far beyond Number precision.
for (const width of [32, 128]) {
  it(`all IPv${width === 32 ? 4 : 6} prefixes conserve addresses when split`, () => {
    const max = (1n << BigInt(width)) - 1n;
    const raw = address => width === 32 ? BigInt(address.toNumber()) : address.toBigInt();
    for (const value of [0n, 1n, max / 2n, max]) {
      const address = width === 32 ? new IPv4Address(Number(value)) : new IPv6Address(value);
      for (let prefix = 0; prefix <= width; prefix++) {
        const subnet = new Subnet(address.toString(), prefix);
        const size = 1n << BigInt(width - prefix);
        const start = value / size * size;
        assert.equal(raw(subnet.network), start);
        assert.equal(raw(subnet.broadcast), start + size - 1n);
        assert.equal(BigInt(subnet.totalHosts), size);
        assert.equal(subnet.contains(address), true);
        if (prefix === width) continue;
        const [left, right] = subnet.split(prefix + 1);
        assert.equal(raw(left.network), start);
        assert.equal(raw(left.broadcast) + 1n, raw(right.network));
        assert.equal(raw(right.broadcast), start + size - 1n);
        assert.equal(left.overlaps(right), false);
        assert.equal(subnet.containsSubnet(left) && subnet.containsSubnet(right), true);
      }
    }
  });
}

describe('Subnet constructor', () => {
  it('normalizes non-network address to network (IPv4)', () => {
    const s = new Subnet('192.168.1.55', 24);
    assert.equal(s.network.toString(), '192.168.1.0');
  });
  it('normalizes non-network address to network (IPv6)', () => {
    const s = new Subnet('2001:db8::ff', 32);
    assert.equal(s.network.toString(), '2001:db8::');
  });
  it('keeps network address unchanged', () => {
    const s = new Subnet('10.0.0.0', 8);
    assert.equal(s.network.toString(), '10.0.0.0');
  });
  it('throws RangeError for invalid IPv4 prefix', () => {
    assert.throws(() => new Subnet('10.0.0.0', 33), RangeError);
    assert.throws(() => new Subnet('10.0.0.0', -1), RangeError);
  });
  it('throws RangeError for invalid IPv6 prefix', () => {
    assert.throws(() => new Subnet('::1', 129), RangeError);
    assert.throws(() => new Subnet('::1', -1), RangeError);
  });
  it('rejects fractional or nonnumeric direct prefixes', () => {
    assert.throws(() => new Subnet('10.0.0.0', 24.5), RangeError);
    assert.throws(() => new Subnet('::1', NaN), RangeError);
  });
});

describe('Subnet.parse', () => {
  it('parses CIDR notation', () => {
    const s = Subnet.parse('192.168.1.0/24');
    assert.equal(s.toString(), '192.168.1.0/24');
  });
  it('bare IPv4 address defaults to /32', () => {
    const s = Subnet.parse('10.0.0.1');
    assert.equal(s.prefix, 32);
  });
  it('bare IPv6 address defaults to /128', () => {
    const s = Subnet.parse('::1');
    assert.equal(s.prefix, 128);
  });
  it('throws on invalid prefix', () => {
    assert.throws(() => Subnet.parse('10.0.0.0/abc'), SyntaxError);
  });
  it('rejects trailing characters in an imported CIDR prefix', () => {
    assert.throws(() => Subnet.parse('10.0.0.0/24abc'), SyntaxError);
  });
  it('rejects multiple separators in an imported CIDR', () => {
    assert.throws(() => Subnet.parse('10.0.0.0/24/32'), SyntaxError);
  });
  it('rejects a fractional imported CIDR prefix', () => {
    assert.throws(() => Subnet.parse('10.0.0.0/24.5'), SyntaxError);
  });
  it('retains whitespace around a valid imported CIDR', () => {
    assert.equal(Subnet.parse(' 10.0.0.0 / 24 ').toString(), '10.0.0.0/24');
  });
  it('parses IPv6 CIDR', () => {
    const s = Subnet.parse('2001:db8::/32');
    assert.equal(s.prefix, 32);
    assert.equal(s.isIPv6, true);
  });
});

describe('Subnet getters — IPv4 /24', () => {
  const s = Subnet.parse('192.168.1.0/24');

  it('network', () => assert.equal(s.network.toString(), '192.168.1.0'));
  it('broadcast', () => assert.equal(s.broadcast.toString(), '192.168.1.255'));
  it('firstHost', () => assert.equal(s.firstHost.toString(), '192.168.1.1'));
  it('lastHost', () => assert.equal(s.lastHost.toString(), '192.168.1.254'));
  it('mask', () => assert.equal(s.mask.toString(), '255.255.255.0'));
  it('wildcard', () => assert.equal(s.wildcard.toString(), '0.0.0.255'));
  it('prefix', () => assert.equal(s.prefix, 24));
  it('totalHosts', () => assert.equal(s.totalHosts, 256));
  it('usableHosts', () => assert.equal(s.usableHosts, 254));
  it('isIPv4', () => assert.equal(s.isIPv4, true));
  it('isIPv6', () => assert.equal(s.isIPv6, false));
});

describe('Subnet getters — edge cases /31 and /32', () => {
  it('/31 has 2 usable hosts (point-to-point)', () => {
    const s = Subnet.parse('10.0.0.0/31');
    assert.equal(s.usableHosts, 2);
    assert.equal(s.totalHosts, 2);
    assert.equal(s.firstHost.toString(), '10.0.0.0');
    assert.equal(s.lastHost.toString(), '10.0.0.1');
  });
  it('/32 has 1 usable host', () => {
    const s = Subnet.parse('10.0.0.1/32');
    assert.equal(s.usableHosts, 1);
    assert.equal(s.totalHosts, 1);
    assert.equal(s.firstHost.toString(), '10.0.0.1');
    assert.equal(s.lastHost.toString(), '10.0.0.1');
  });
});

describe('Subnet getters — IPv6', () => {
  const s = Subnet.parse('2001:db8::/64');

  it('network', () => assert.equal(s.network.toString(), '2001:db8::'));
  it('prefix', () => assert.equal(s.prefix, 64));
  it('isIPv6', () => assert.equal(s.isIPv6, true));
  it('totalHosts is BigInt', () => assert.equal(typeof s.totalHosts, 'bigint'));
  it('totalHosts = 2^64', () => assert.equal(s.totalHosts, 2n ** 64n));
  it('/128 firstHost equals network', () => {
    const h = Subnet.parse('::1/128');
    assert.equal(h.firstHost.toString(), '::1');
    assert.equal(h.lastHost.toString(), '::1');
  });
  it('/127 includes both usable endpoints', () => {
    const pair = Subnet.parse('2001:db8::2/127');
    assert.equal(pair.usableHosts, 2n);
    assert.equal(pair.firstHost.toString(), '2001:db8::2');
    assert.equal(pair.lastHost.toString(), '2001:db8::3');
  });

  // TEST-007: IPv6 usableHosts and firstHost
  // IPv6 reserves no network address, so the range must agree with usableHosts.
  it('firstHost is the network address', () => {
    assert.equal(s.firstHost.toString(), '2001:db8::');
  });
  it('usableHosts equals totalHosts for IPv6', () => {
    assert.equal(s.usableHosts, 2n ** 64n);
  });

  // TEST-005: IPv6 lastHost for prefix < 128
  it('lastHost equals broadcast for prefix < 128', () => {
    assert.equal(s.lastHost.toString(), s.broadcast.toString());
  });
});

describe('Subnet getters — /0 boundary', () => {
  it('0.0.0.0/0 covers entire IPv4 space', () => {
    const s = Subnet.parse('0.0.0.0/0');
    assert.equal(s.network.toString(), '0.0.0.0');
    assert.equal(s.broadcast.toString(), '255.255.255.255');
    assert.equal(s.totalHosts, 4294967296);
  });
  it('::/0 covers entire IPv6 space', () => {
    const s = Subnet.parse('::/0');
    assert.equal(s.network.toString(), '::');
    assert.equal(s.prefix, 0);
    assert.equal(s.totalHosts, 2n ** 128n);
  });
});

describe('Subnet family flags', () => {
  it('reports IPv4 and IPv6 flags for IPv4 subnets', () => {
    const s = Subnet.parse('10.0.0.0/8');
    assert.equal(s.isIPv4, true);
    assert.equal(s.isIPv6, false);
  });

  it('reports IPv4 and IPv6 flags for IPv6 subnets', () => {
    const s = Subnet.parse('2001:db8::/32');
    assert.equal(s.isIPv4, false);
    assert.equal(s.isIPv6, true);
  });
});

describe('Subnet.contains', () => {
  const s = Subnet.parse('192.168.1.0/24');

  it('contains address inside subnet', () => {
    assert.equal(s.contains('192.168.1.100'), true);
  });
  it('contains network address', () => {
    assert.equal(s.contains('192.168.1.0'), true);
  });
  it('contains broadcast address', () => {
    assert.equal(s.contains('192.168.1.255'), true);
  });
  it('rejects address outside subnet', () => {
    assert.equal(s.contains('192.168.2.1'), false);
  });
  it('rejects address in different /8', () => {
    assert.equal(s.contains('10.0.0.1'), false);
  });

  // TEST-002: IPv6 contains
  it('contains IPv6 address inside subnet', () => {
    assert.equal(Subnet.parse('2001:db8::/32').contains('2001:db8::1'), true);
  });
  it('rejects IPv6 address outside subnet', () => {
    assert.equal(Subnet.parse('2001:db8::/32').contains('2001:db9::1'), false);
  });
});

describe('Subnet.containsSubnet', () => {
  it('larger subnet contains smaller', () => {
    const big = Subnet.parse('10.0.0.0/8');
    const small = Subnet.parse('10.1.0.0/16');
    assert.equal(big.containsSubnet(small), true);
  });
  it('smaller does not contain larger', () => {
    const big = Subnet.parse('10.0.0.0/8');
    const small = Subnet.parse('10.1.0.0/16');
    assert.equal(small.containsSubnet(big), false);
  });
  it('v4/v6 mismatch returns false', () => {
    const v4 = Subnet.parse('10.0.0.0/8');
    const v6 = Subnet.parse('2001:db8::/32');
    assert.equal(v4.containsSubnet(v6), false);
  });
  it('identical subnets contain each other', () => {
    const a = Subnet.parse('192.168.1.0/24');
    const b = Subnet.parse('192.168.1.0/24');
    assert.equal(a.containsSubnet(b), true);
  });

  // TEST-003: IPv6 containsSubnet
  it('IPv6 larger subnet contains smaller', () => {
    assert.equal(
      Subnet.parse('2001:db8::/32').containsSubnet(Subnet.parse('2001:db8:1::/48')),
      true,
    );
  });
  it('IPv6 rejects non-contained subnet', () => {
    assert.equal(
      Subnet.parse('2001:db8::/32').containsSubnet(Subnet.parse('2001:db9::/48')),
      false,
    );
  });
});

describe('Subnet.overlaps', () => {
  it('overlapping subnets', () => {
    const a = Subnet.parse('10.0.0.0/8');
    const b = Subnet.parse('10.1.0.0/16');
    assert.equal(a.overlaps(b), true);
  });
  it('non-overlapping subnets', () => {
    const a = Subnet.parse('192.168.1.0/24');
    const b = Subnet.parse('10.0.0.0/8');
    assert.equal(a.overlaps(b), false);
  });
  it('identical subnets overlap', () => {
    const a = Subnet.parse('192.168.1.0/24');
    const b = Subnet.parse('192.168.1.0/24');
    assert.equal(a.overlaps(b), true);
  });
  it('v4/v6 mismatch returns false', () => {
    const v4 = Subnet.parse('10.0.0.0/8');
    const v6 = Subnet.parse('2001:db8::/32');
    assert.equal(v4.overlaps(v6), false);
  });

  // TEST-004: IPv6 overlaps
  it('IPv6 overlapping subnets', () => {
    assert.equal(
      Subnet.parse('2001:db8::/32').overlaps(Subnet.parse('2001:db8:1::/48')),
      true,
    );
  });
  it('IPv6 non-overlapping subnets', () => {
    assert.equal(
      Subnet.parse('2001:db8::/32').overlaps(Subnet.parse('2001:db9::/32')),
      false,
    );
  });
});

describe('Subnet.split', () => {
  it('/24 → /25 produces 2 subnets', () => {
    const s = Subnet.parse('192.168.1.0/24');
    const halves = s.split(25);
    assert.equal(halves.length, 2);
    assert.equal(halves[0].toString(), '192.168.1.0/25');
    assert.equal(halves[1].toString(), '192.168.1.128/25');
  });
  it('/24 → /26 produces 4 subnets', () => {
    const s = Subnet.parse('192.168.0.0/24');
    const parts = s.split(26);
    assert.equal(parts.length, 4);
  });
  it('throws RangeError when newPrefix <= current', () => {
    const s = Subnet.parse('192.168.1.0/24');
    assert.throws(() => s.split(24), RangeError);
    assert.throws(() => s.split(20), RangeError);
  });
  it('throws RangeError for /32 split', () => {
    const s = Subnet.parse('10.0.0.1/32');
    assert.throws(() => s.split(33), RangeError);
  });
  it('splits IPv6 subnet', () => {
    const s = Subnet.parse('2001:db8::/32');
    const halves = s.split(33);
    assert.equal(halves.length, 2);
    assert.equal(halves[0].prefix, 33);
  });
});

describe('Subnet.toString', () => {
  it('toString returns CIDR notation', () => {
    assert.equal(Subnet.parse('10.0.0.0/8').toString(), '10.0.0.0/8');
  });
});

describe('Subnet.getRFCInfo', () => {
  it('10.0.0.0/8 matches RFC1918', () => {
    const info = Subnet.parse('10.0.0.0/8').getRFCInfo();
    assert.ok(info.length > 0);
    assert.ok(info.some(r => r.name === 'RFC1918'));
  });
  it('10.1.0.0/16 matches RFC1918 (contained in 10.0.0.0/8)', () => {
    const info = Subnet.parse('10.1.0.0/16').getRFCInfo();
    assert.ok(info.some(r => r.name === 'RFC1918'));
  });
  it('8.8.8.8/32 returns no special info', () => {
    const info = Subnet.parse('8.8.8.8/32').getRFCInfo();
    assert.equal(info.length, 0);
  });
});

describe('Subnet.getClassInfo', () => {
  it('10.0.0.0/8 is Class A', () => {
    const ci = Subnet.parse('10.0.0.0/8').getClassInfo();
    assert.equal(ci.class, 'A');
    assert.equal(ci.defaultPrefix, 8);
    assert.equal(ci.isClassful, true);
  });
  it('172.16.0.0/12 is Class B', () => {
    const ci = Subnet.parse('172.16.0.0/12').getClassInfo();
    assert.equal(ci.class, 'B');
  });
  it('192.168.1.0/24 is Class C', () => {
    const ci = Subnet.parse('192.168.1.0/24').getClassInfo();
    assert.equal(ci.class, 'C');
    assert.equal(ci.isClassful, true);
  });
  it('224.0.0.0/4 is Class D', () => {
    const ci = Subnet.parse('224.0.0.0/4').getClassInfo();
    assert.equal(ci.class, 'D');
  });
  it('240.0.0.0/4 is Class E', () => {
    const ci = Subnet.parse('240.0.0.0/4').getClassInfo();
    assert.equal(ci.class, 'E');
  });
  it('IPv6 returns null', () => {
    assert.equal(Subnet.parse('2001:db8::/32').getClassInfo(), null);
  });
});

describe('Subnet constructor — prefix type strictness (audit regression)', () => {
  // Number() coercion turned "", null and [] into /0, i.e. the whole
  // address space, instead of reporting a programming error.
  for (const bad of ['', null, undefined, [], true, '0x10', '24', 24.5, NaN]) {
    it(`rejects prefix ${JSON.stringify(bad) ?? String(bad)}`, () => {
      assert.throws(() => new Subnet('10.1.2.3', bad), RangeError);
    });
  }

  it('still accepts integer prefixes', () => {
    assert.equal(new Subnet('10.1.2.3', 24).toString(), '10.1.2.0/24');
  });
});
