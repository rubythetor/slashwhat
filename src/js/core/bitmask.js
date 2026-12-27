/*! © 2026 slashwhat. MIT License. */
// bitmask.js — Shared bit-level operations for IPv4 (32-bit number) and IPv6 (128-bit BigInt).
// Centralized here so that subnet.js, ipv4.js, and ipv6.js all share one
// implementation of mask math. Every function handles both number and BigInt
// to support dual-stack (v4/v6) without branching at the call site.

export const MAX_IPV6 = (1n << 128n) - 1n;

// Reject coercion before bit shifts can silently select a different network.
export function prefixToMask4(prefix) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) throw new RangeError(`Invalid IPv4 prefix: ${prefix}`);
  if (prefix === 0) return 0;
  return (~0 << (32 - prefix)) >>> 0;
}

// Keep the integer-prefix contract identical across IPv4 and BigInt masks.
export function prefixToMask6(prefix) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) throw new RangeError(`Invalid IPv6 prefix: ${prefix}`);
  if (prefix === 0) return 0n;
  return MAX_IPV6 << (128n - BigInt(prefix)) & MAX_IPV6;
}

// Zero out host bits, yielding the network address for subnet containment checks and display.
export function applyMask(addr, mask) {
  if (typeof addr === 'bigint') return addr & mask;
  return (addr & mask) >>> 0;
}

// Bitwise NOT — computes the wildcard (inverse) mask.
// Used to derive broadcast address: network | wildcard.
export function invertMask(mask) {
  if (typeof mask === 'bigint') return (~mask) & MAX_IPV6;
  return (~mask) >>> 0;
}
