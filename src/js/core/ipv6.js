/*! © 2026 slashwhat. MIT License. */
// ipv6.js — IPv6 address representation.
// Stores the address as a 128-bit BigInt internally. BigInt is the only
// native JS type that can hold a full IPv6 address without precision loss.
// Handles parsing of all standard notations: full, compressed (::), and
// mixed IPv4-mapped (::ffff:1.2.3.4).

import { MAX_IPV6 } from './bitmask.js';

export class IPv6Address {
  #value;

  // Accepts either an IPv6 string or a raw 128-bit BigInt.
  // The BigInt path is used internally by Subnet for arithmetic results.
  constructor(input) {
    if (typeof input === 'bigint') {
      if (input < 0n || input > MAX_IPV6) {
        throw new RangeError('IPv6 value out of range');
      }
      this.#value = input;
    } else if (typeof input === 'string') {
      this.#value = IPv6Address.#parseStr(input);
    } else {
      throw new TypeError('IPv6Address requires a string or BigInt');
    }
  }

  // Handles all standard IPv6 notations: mixed v4-mapped, :: shorthand, and full 8-group. Multi-step avoids a single complex regex.
  static #parseStr(str) {
    const trimmed = str.trim();

    // Handle mixed IPv4-mapped notation by converting the trailing dotted
    // decimal into two hex groups, then recursing to parse the pure hex form.
    const mixedMatch = trimmed.match(/^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (mixedMatch) {
      const v4Part = mixedMatch[2];
      const parts = v4Part.split('.');
      // Match the IPv4 parser's leading-zero rule so an address is never
      // valid in mixed notation but invalid as plain dotted decimal.
      if (parts.some(p => p.length > 1 && p.startsWith('0'))) {
        throw new SyntaxError(`Invalid mixed IPv6 address: ${str}`);
      }
      const octets = parts.map(Number);
      if (octets.some(o => o > 255)) {
        throw new SyntaxError(`Invalid mixed IPv6 address: ${str}`);
      }
      const hex1 = ((octets[0] << 8) | octets[1]).toString(16);
      const hex2 = ((octets[2] << 8) | octets[3]).toString(16);
      const prefix = mixedMatch[1];
      return IPv6Address.#parseStr(`${prefix}${hex1}:${hex2}`);
    }

    // Expand :: by splitting on it and filling in the missing zero groups
    // to bring the total to exactly 8 groups.
    let fullStr = trimmed;
    if (fullStr.includes('::')) {
      const parts = fullStr.split('::');
      if (parts.length > 2) throw new SyntaxError(`Invalid IPv6: multiple :: in ${str}`);
      const left = parts[0] ? parts[0].split(':') : [];
      const right = parts[1] ? parts[1].split(':') : [];
      const missing = 8 - left.length - right.length;
      // RFC 4291: "::" replaces one or more zero groups, so eight explicit
      // groups plus "::" is malformed, not a harmless no-op.
      if (missing < 1) throw new SyntaxError(`Invalid IPv6 address: ${str}`);
      const middle = Array(missing).fill('0');
      fullStr = [...left, ...middle, ...right].join(':');
    }

    const groups = fullStr.split(':');
    if (groups.length !== 8) {
      throw new SyntaxError(`Invalid IPv6 address (expected 8 groups): ${str}`);
    }

    let result = 0n;
    for (let i = 0; i < 8; i++) {
      const g = groups[i];
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) {
        throw new SyntaxError(`Invalid IPv6 group: "${g}"`);
      }
      result = (result << 16n) | BigInt(parseInt(g, 16));
    }
    return result;
  }

  // Raw 128-bit value for bitmask operations, analogous to IPv4Address.toNumber().
  toBigInt() {
    return this.#value;
  }

  // Array of 8 group values (0–65535) — used by toString for formatting.
  toGroups() {
    const groups = [];
    let val = this.#value;
    for (let i = 7; i >= 0; i--) {
      groups[i] = Number(val & 0xFFFFn);
      val >>= 16n;
    }
    return groups;
  }

  // RFC 5952 compressed form: find the longest run of consecutive all-zero
  // groups and replace it with ::. Only collapses if the run is 2+ groups.
  toString() {
    const groups = this.toGroups().map(g => g.toString(16));

    let bestStart = -1;
    let bestLen = 0;
    let curStart = -1;
    let curLen = 0;

    for (let i = 0; i < 8; i++) {
      if (groups[i] === '0') {
        if (curStart === -1) curStart = i;
        curLen++;
        if (curLen > bestLen) {
          bestStart = curStart;
          bestLen = curLen;
        }
      } else {
        curStart = -1;
        curLen = 0;
      }
    }

    if (bestLen < 2) return groups.join(':');

    const left = groups.slice(0, bestStart).join(':');
    const right = groups.slice(bestStart + bestLen).join(':');
    return `${left}::${right}`;
  }
}
