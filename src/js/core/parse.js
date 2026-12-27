/*! © 2026 slashwhat. MIT License. */
// parse.js — Network input parsing and display formatting utilities.
// Handles the various formats users might type into the subnet input field
// and provides display helpers for the table.

// Users can enter familiar dotted masks instead of prefix lengths; require
// contiguous bits so the result still represents exactly one CIDR network.
export function dottedMaskToPrefix(mask) {
  const parts = mask.split('.');
  if (parts.length !== 4) throw new Error(`Invalid mask: ${mask}`);
  let bits = 0;
  let seenZero = false;
  for (const p of parts) {
    // A partial decimal parse would silently turn a malformed mask into a valid one.
    // Leading zeros are rejected for the same octal-ambiguity reason the
    // address parser rejects them.
    if (!/^(0|[1-9]\d*)$/.test(p)) throw new Error(`Invalid mask octet: ${p}`);
    const n = Number(p);
    if (n > 255) throw new Error(`Invalid mask octet: ${p}`);
    for (let i = 7; i >= 0; i--) {
      if ((n >> i) & 1) {
        if (seenZero) throw new Error(`Invalid mask: ${mask}`);
        bits++;
      } else {
        seenZero = true;
      }
    }
  }
  return bits;
}

// Parse flexible user input into { addr, prefix }.
// Accepts multiple formats so users don't need to remember exact syntax:
//   - CIDR:  "192.168.0.0/24"
//   - Mask after slash: "192.168.0.0/255.255.255.0"
//   - Space-separated: "192.168.0.0 255.255.255.0" or "192.168.0.0 24"
//   - Bare address: "192.168.0.0" (defaults to /32 host route)
export function parseSubnetInput(raw) {
  const s = raw.trim();
  if (!s) throw new Error('Enter a network address');

  if (s.includes('/')) {
    const slashIdx = s.indexOf('/');
    // A second separator must not be discarded as if it were harmless suffix text.
    if (s.indexOf('/', slashIdx + 1) !== -1) throw new Error(`Invalid subnet: ${s}`);
    const addr = s.substring(0, slashIdx).trim();
    const rest = s.substring(slashIdx + 1).trim();
    // Detect dotted-decimal mask after the slash (e.g. /255.255.255.0)
    if (rest.includes('.')) {
      // Dotted masks are an IPv4 notation; applied to IPv6 they would be
      // silently reinterpreted as a (wrong) prefix length.
      if (addr.includes(':')) throw new Error(`Invalid prefix: ${rest}`);
      return { addr, prefix: dottedMaskToPrefix(rest) };
    }
    // Full decimal validation also rejects malformed leading-zero CIDR tokens.
    if (!/^(0|[1-9]\d*)$/.test(rest)) throw new Error(`Invalid prefix: ${rest}`);
    return { addr, prefix: Number(rest) };
  }

  // Space-separated format: "10.0.0.0 255.0.0.0" or "10.0.0.0 24".
  // A dotted mask is IPv4-only; a bare number is a prefix length for either
  // family, so both read the same way a router's CLI would accept them.
  const spaceIdx = s.search(/\s/);
  if (spaceIdx !== -1) {
    const addr = s.substring(0, spaceIdx).trim();
    const rest = s.substring(spaceIdx).trim();
    if (!addr.includes(':') && rest.includes('.')) return { addr, prefix: dottedMaskToPrefix(rest) };
    if (!/^(0|[1-9]\d*)$/.test(rest)) throw new Error(`Invalid prefix: ${rest}`);
    return { addr, prefix: Number(rest) };
  }

  // Bare address without prefix — default to host route (/128 for IPv6, /32 for IPv4).
  if (s.includes(':')) return { addr: s, prefix: 128 };
  return { addr: s, prefix: 32 };
}

// Format an address range in one of five display styles with a configurable
// separator between start and end addresses. Shared leading octets carry no
// information within a row, so every style but "full" abbreviates them:
//   short:   "x.x.0.0 to x.x.15.255"   — each shared octet = x (default)
//   shorter: "x.0.0 to x.15.255"        — all shared octets collapsed to one x
//   full:    "192.168.0.0 to 192.168.15.255" — complete addresses
//   tail:    "0.0 to 15.255"            — only the differing octets
//   dots:    "..0.0 to ..15.255"        — dots replace shared octets
// IPv6 and ranges with no shared octet fall back to the full form.
export function formatRange(startStr, endStr, style = 'short', sep = ' to ') {
  const full = `${startStr}${sep}${endStr}`;
  if (style === 'full') return full;

  const a = startStr.split('.');
  const b = endStr.split('.');
  if (a.length !== 4 || b.length !== 4) return full;

  // Count shared leading octets (up to 3 — always show at least the last octet).
  let common = 0;
  while (common < 3 && a[common] === b[common]) common++;
  if (common === 0) return full;

  const aTail = a.slice(common).join('.');
  const bTail = b.slice(common).join('.');
  if (style === 'tail') return `${aTail}${sep}${bTail}`;
  if (style === 'dots') return `..${aTail}${sep}..${bTail}`;
  const prefix = style === 'short' ? Array(common).fill('x').join('.') : 'x';
  return `${prefix}.${aTail}${sep}${prefix}.${bTail}`;
}
