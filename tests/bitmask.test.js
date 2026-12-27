import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_IPV6,
  prefixToMask4, prefixToMask6,
  applyMask, invertMask,
} from '../src/js/core/bitmask.js';

// Coercion must not turn an invalid prefix into a different network mask.
for (const fn of [prefixToMask4, prefixToMask6]) {
  for (const bad of [NaN, undefined, null, false, '', '0', '24', [], 0.5]) {
    it(`${fn.name} rejects non-integer prefix ${String(bad)}`, () => {
      assert.throws(() => fn(bad), RangeError);
    });
  }
}

describe('bitmask constants', () => {
  it('MAX_IPV6 equals 2^128 - 1', () => assert.equal(MAX_IPV6, (1n << 128n) - 1n));
});

describe('prefixToMask4', () => {
  it('/0 → 0', () => assert.equal(prefixToMask4(0), 0));
  it('/8 → 0xFF000000', () => assert.equal(prefixToMask4(8), 0xFF000000));
  it('/16 → 0xFFFF0000', () => assert.equal(prefixToMask4(16), 0xFFFF0000));
  it('/24 → 0xFFFFFF00', () => assert.equal(prefixToMask4(24), 0xFFFFFF00));
  it('/32 → 0xFFFFFFFF', () => assert.equal(prefixToMask4(32), 0xFFFFFFFF));
  it('throws RangeError for -1', () => {
    assert.throws(() => prefixToMask4(-1), RangeError);
  });
  it('throws RangeError for 33', () => {
    assert.throws(() => prefixToMask4(33), RangeError);
  });
});

describe('prefixToMask6', () => {
  it('/0 → 0n', () => assert.equal(prefixToMask6(0), 0n));
  it('/128 → MAX_IPV6', () => assert.equal(prefixToMask6(128), MAX_IPV6));
  it('/64 has upper 64 bits set', () => {
    const mask = prefixToMask6(64);
    const expected = MAX_IPV6 << 64n & MAX_IPV6;
    assert.equal(mask, expected);
  });
  it('throws RangeError for -1', () => {
    assert.throws(() => prefixToMask6(-1), RangeError);
  });
  it('throws RangeError for 129', () => {
    assert.throws(() => prefixToMask6(129), RangeError);
  });
});

describe('applyMask', () => {
  it('Number: masks off host bits', () => {
    assert.equal(applyMask(0xC0A801FF, 0xFFFFFF00), 0xC0A80100);
  });
  it('Number: mask 0 returns 0', () => {
    assert.equal(applyMask(0xC0A801FF, 0), 0);
  });
  it('Number: mask MAX returns original', () => {
    assert.equal(applyMask(0xC0A801FF, 0xFFFFFFFF), 0xC0A801FF);
  });
  it('BigInt: masks off host bits', () => {
    const addr = MAX_IPV6; // all 128 bits set
    const mask = prefixToMask6(64);
    assert.equal(applyMask(addr, mask), mask);
  });
});

describe('invertMask', () => {
  it('Number: inverts /24 mask', () => {
    assert.equal(invertMask(0xFFFFFF00), 0x000000FF);
  });
  it('Number: inverts 0 to MAX', () => {
    assert.equal(invertMask(0), 0xFFFFFFFF);
  });
  it('Number: inverts MAX to 0', () => {
    assert.equal(invertMask(0xFFFFFFFF), 0);
  });
  it('BigInt: inverts /64 mask to lower 64 wildcard', () => {
    const mask = prefixToMask6(64);
    const wild = invertMask(mask);
    assert.equal(wild, (1n << 64n) - 1n);
  });
  it('BigInt: inverts 0n to MAX_IPV6', () => {
    assert.equal(invertMask(0n), MAX_IPV6);
  });
  it('BigInt: does not overflow 128 bits', () => {
    const wild = invertMask(0n);
    assert.ok(wild <= MAX_IPV6);
  });
});
