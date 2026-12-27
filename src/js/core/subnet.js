/*! © 2026 slashwhat. MIT License. */
// subnet.js — Central Subnet class for IPv4 and IPv6 CIDR calculations.
// This is the primary domain object: it takes a network address + prefix and
// provides all derived properties (broadcast, host range, mask, host counts).
// Dual-stack: the same class handles both IPv4 (32-bit numbers) and IPv6
// (128-bit BigInts), branching on the #isV4 flag.

import { IPv4Address } from './ipv4.js';
import { IPv6Address } from './ipv6.js';
import {
  prefixToMask4, prefixToMask6, applyMask, invertMask,
} from './bitmask.js';
import { RFC_RANGES, CLASS_RANGES } from './constants.js';

// Parsed form of the special-use registry, filled on first use.
let parsedRfcRanges = null;

// The registry never changes at runtime, but every table row asks about it;
// parsing it once keeps tooltip rendering from re-parsing 30 CIDRs per row.
// Built lazily because Subnet is not defined until further down this module.
function rfcRanges() {
  parsedRfcRanges ??= RFC_RANGES.map(rfc => ({ rfc, subnet: Subnet.parse(rfc.cidr) }));
  return parsedRfcRanges;
}

export class Subnet {
  #address;    // IPv4Address or IPv6Address (always the network address)
  #prefix;     // CIDR prefix length (0–32 for v4, 0–128 for v6)
  #isV4;       // true for IPv4, false for IPv6

  // Constructor always normalizes the input address to the network address
  // by applying the mask. This means Subnet("192.168.1.55", 24) stores
  // 192.168.1.0 — the caller doesn't need to pre-compute the network.
  constructor(addressStr, prefixLen) {
    // Coercing would turn "", null or [] into /0 — the entire address space —
    // so anything but a real integer is a caller bug worth surfacing.
    if (!Number.isInteger(prefixLen)) throw new RangeError(`Invalid prefix: ${prefixLen}`);
    this.#prefix = prefixLen;
    const trimmed = typeof addressStr === 'string' ? addressStr.trim() : addressStr;

    // Detect IPv6 by the presence of a colon — IPv4 never contains colons.
    if (typeof trimmed === 'string' && trimmed.includes(':')) {
      this.#isV4 = false;
      if (this.#prefix < 0 || this.#prefix > 128) throw new RangeError(`Invalid IPv6 prefix: ${this.#prefix}`);
      const addr = new IPv6Address(trimmed);
      const mask = prefixToMask6(this.#prefix);
      const networkVal = applyMask(addr.toBigInt(), mask);
      this.#address = new IPv6Address(networkVal);
    } else {
      this.#isV4 = true;
      if (this.#prefix < 0 || this.#prefix > 32) throw new RangeError(`Invalid IPv4 prefix: ${this.#prefix}`);
      const addr = new IPv4Address(trimmed);
      const mask = prefixToMask4(this.#prefix);
      const networkVal = applyMask(addr.toNumber(), mask);
      this.#address = new IPv4Address(networkVal);
    }
  }

  // Saved configs and core callers need a strict CIDR gateway; bare addresses
  // remain valid single-host networks for compatibility.
  static parse(cidr) {
    const str = cidr.trim();
    const slashIdx = str.indexOf('/');
    if (slashIdx === -1) {
      if (str.includes(':')) return new Subnet(str, 128);
      return new Subnet(str, 32);
    }
    // Imported CIDRs must consume one complete prefix token, never a partial number.
    if (str.indexOf('/', slashIdx + 1) !== -1) throw new SyntaxError(`Invalid CIDR: ${str}`);
    const addrPart = str.substring(0, slashIdx);
    const prefixPart = str.substring(slashIdx + 1).trim();
    if (!/^(0|[1-9]\d*)$/.test(prefixPart)) throw new SyntaxError(`Invalid prefix: ${prefixPart}`);
    return new Subnet(addrPart, Number(prefixPart));
  }

  // --- Getters ---
  // Each getter computes its value on demand from the stored address and prefix.
  // This avoids stale cached values and keeps the object immutable.

  // Expose the stored network address (getter because backing store is private).
  get network() {
    return this.#address;
  }

  // Broadcast = network OR wildcard. For IPv4, this is the last address
  // in the range; for IPv6, it's the all-nodes address equivalent.
  get broadcast() {
    if (this.#isV4) {
      const wild = invertMask(prefixToMask4(this.#prefix));
      return new IPv4Address((this.#address.toNumber() | wild) >>> 0);
    }
    const wild = invertMask(prefixToMask6(this.#prefix));
    return new IPv6Address(this.#address.toBigInt() | wild);
  }

  // IPv4 point-to-point prefixes use both endpoints; larger IPv4 ranges omit
  // the network address. IPv6 has no network or broadcast address to reserve,
  // so its range starts at the first address and agrees with usableHosts.
  get firstHost() {
    if (!this.#isV4 || this.#prefix >= 31) return this.#address;
    return new IPv4Address((this.#address.toNumber() + 1) >>> 0);
  }

  // Last usable host: broadcast - 1, with the same /31 and /32 exceptions.
  get lastHost() {
    if (this.#isV4) {
      if (this.#prefix === 32) return this.#address;
      if (this.#prefix === 31) return this.broadcast;
      return new IPv4Address((this.broadcast.toNumber() - 1) >>> 0);
    }
    if (this.#prefix === 128) return this.#address;
    return this.broadcast;
  }

  // Subnet mask for display and ACL configuration.
  get mask() {
    if (this.#isV4) return new IPv4Address(prefixToMask4(this.#prefix));
    return new IPv6Address(prefixToMask6(this.#prefix));
  }

  // Inverse mask (wildcard) — used in Cisco ACL notation and broadcast derivation.
  get wildcard() {
    if (this.#isV4) return new IPv4Address(invertMask(prefixToMask4(this.#prefix)));
    return new IPv6Address(invertMask(prefixToMask6(this.#prefix)));
  }

  // Read-only accessor for the CIDR prefix length.
  get prefix() {
    return this.#prefix;
  }

  // Total addresses in the range (including network and broadcast).
  // IPv6 uses BigInt because 2^128 overflows Number.
  get totalHosts() {
    if (this.#isV4) return Math.pow(2, 32 - this.#prefix);
    return 2n ** BigInt(128 - this.#prefix);
  }

  // Usable hosts: total minus network and broadcast addresses.
  // /32 = 1 host, /31 = 2 hosts (point-to-point, no broadcast overhead).
  get usableHosts() {
    if (this.#isV4) {
      const total = this.totalHosts;
      if (this.#prefix === 32) return 1;
      if (this.#prefix === 31) return 2;
      return total - 2;
    }
    return this.totalHosts;
  }

  // Protocol family flags so callers can branch without inspecting the address type.
  get isIPv4() { return this.#isV4; }
  get isIPv6() { return !this.#isV4; }

  // --- Methods ---

  // Check if a single address falls within this subnet.
  contains(address) {
    if (this.#isV4) {
      const addr = (address instanceof IPv4Address) ? address : new IPv4Address(address);
      const mask = prefixToMask4(this.#prefix);
      return applyMask(addr.toNumber(), mask) === this.#address.toNumber();
    }
    const addr = (address instanceof IPv6Address) ? address : new IPv6Address(address);
    const mask = prefixToMask6(this.#prefix);
    return applyMask(addr.toBigInt(), mask) === this.#address.toBigInt();
  }

  // Tree validation and RFC matching require both endpoints, not just the network address.
  containsSubnet(other) {
    if (this.#isV4 !== other.isIPv4) return false;
    if (other.prefix < this.#prefix) return false;
    return this.contains(other.network) && this.contains(other.broadcast);
  }

  // Check if two subnets share any addresses.
  overlaps(other) {
    if (this.#isV4 !== other.isIPv4) return false;
    return this.contains(other.network) || this.contains(other.broadcast) ||
           other.contains(this.network) || other.contains(this.broadcast);
  }

  // Splits must cover the whole source range; reject invalid targets before
  // NaN can produce an empty result or coercion can select a different prefix.
  split(newPrefix) {
    if (!Number.isInteger(newPrefix) || newPrefix <= this.#prefix) {
      throw new RangeError('New prefix must be an integer larger than current prefix');
    }
    const maxPrefix = this.#isV4 ? 32 : 128;
    if (newPrefix > maxPrefix) throw new RangeError(`Prefix cannot exceed ${maxPrefix}`);

    const results = [];
    const count = Math.pow(2, newPrefix - this.#prefix);

    if (this.#isV4) {
      const step = Math.pow(2, 32 - newPrefix);
      let current = this.#address.toNumber();
      for (let i = 0; i < count; i++) {
        results.push(new Subnet(new IPv4Address(current).toString(), newPrefix));
        current = (current + step) >>> 0;
      }
    } else {
      const step = 1n << BigInt(128 - newPrefix);
      let current = this.#address.toBigInt();
      for (let i = 0; i < count; i++) {
        results.push(new Subnet(new IPv6Address(current).toString(), newPrefix));
        current += step;
      }
    }
    return results;
  }

  // CIDR notation for display and serialization.
  toString() {
    return `${this.#address.toString()}/${this.#prefix}`;
  }

  // Match this subnet against known RFC special-use ranges (RFC 1918,
  // RFC 5737, etc.) to help users identify private, documentation, and
  // reserved address space. Only ranges that hold the whole subnet match.
  getRFCInfo() {
    return rfcRanges()
      .filter(({ subnet }) => subnet.containsSubnet(this))
      .map(({ rfc }) => rfc);
  }

  // A block larger than a special-use range is not simply "public": part of
  // it is reserved. Report the ranges it swallows so the tooltip can say so.
  getContainedRFCInfo() {
    return rfcRanges()
      .filter(({ subnet }) => this.containsSubnet(subnet) && !subnet.containsSubnet(this))
      .map(({ rfc }) => rfc);
  }

  // Identify the legacy classful network class (A/B/C/D/E) for IPv4.
  // Returns null for IPv6 since classful addressing is IPv4-only.
  getClassInfo() {
    if (!this.#isV4) return null;
    const num = this.#address.toNumber();
    for (const cls of CLASS_RANGES) {
      if (num >= cls.start && num <= cls.end) {
        return {
          class: cls.class,
          range: cls.range,
          defaultPrefix: cls.defaultPrefix,
          isClassful: this.#prefix === cls.defaultPrefix,
        };
      }
    }
    return null;
  }
}
