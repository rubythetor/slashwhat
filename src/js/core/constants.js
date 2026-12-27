/*! © 2026 slashwhat. MIT License. */
// constants.js — Network reference data: RFC special-use ranges and classful ranges.
// This is pure static data with no logic. Consumed by Subnet.getRFCInfo() and
// Subnet.getClassInfo() to annotate subnets with standards compliance info.

// IANA special-use address registries. Each entry identifies an RFC and
// the CIDR block it reserves. Used to tell users "this is a private range"
// or "this is documentation space" etc.
export const RFC_RANGES = [
  { name: 'RFC1918', cidr: '10.0.0.0/8', description: 'Private-Use (Class A)' },
  { name: 'RFC1918', cidr: '172.16.0.0/12', description: 'Private-Use (Class B)' },
  { name: 'RFC1918', cidr: '192.168.0.0/16', description: 'Private-Use (Class C)' },
  { name: 'RFC6598', cidr: '100.64.0.0/10', description: 'Shared Address Space (CGN/CGNAT)' },
  { name: 'RFC5737', cidr: '192.0.2.0/24', description: 'Documentation (TEST-NET-1)' },
  { name: 'RFC5737', cidr: '198.51.100.0/24', description: 'Documentation (TEST-NET-2)' },
  { name: 'RFC5737', cidr: '203.0.113.0/24', description: 'Documentation (TEST-NET-3)' },
  { name: 'RFC1122', cidr: '127.0.0.0/8', description: 'Loopback' },
  { name: 'RFC3927', cidr: '169.254.0.0/16', description: 'Link-Local' },
  { name: 'RFC5771', cidr: '224.0.0.0/4', description: 'Multicast' },
  { name: 'RFC919', cidr: '255.255.255.255/32', description: 'Limited Broadcast' },
  { name: 'RFC1122', cidr: '0.0.0.0/8', description: 'This Host on This Network' },
  { name: 'RFC6890', cidr: '192.0.0.0/24', description: 'IETF Protocol Assignments' },
  { name: 'RFC2544', cidr: '198.18.0.0/15', description: 'Benchmarking' },
  { name: 'RFC3068', cidr: '192.88.99.0/24', description: '6to4 Relay Anycast (Deprecated)' },
  { name: 'RFC1112', cidr: '240.0.0.0/4', description: 'Reserved (Class E)' },
  { name: 'RFC7535', cidr: '192.31.196.0/24', description: 'AS112-v4' },
  { name: 'RFC7450', cidr: '192.52.193.0/24', description: 'AMT' },
  { name: 'RFC7534', cidr: '192.175.48.0/24', description: 'Direct Delegation AS112 Service' },
  // IPv6
  { name: 'RFC4193', cidr: 'fc00::/7', description: 'Unique Local Address (ULA)' },
  { name: 'RFC4291', cidr: 'fe80::/10', description: 'Link-Local Unicast' },
  { name: 'RFC4291', cidr: '::1/128', description: 'Loopback' },
  { name: 'RFC4291', cidr: '::/128', description: 'Unspecified Address' },
  { name: 'RFC4291', cidr: 'ff00::/8', description: 'Multicast' },
  { name: 'RFC3849', cidr: '2001:db8::/32', description: 'Documentation' },
  { name: 'RFC4380', cidr: '2001::/32', description: 'Teredo Tunneling' },
  { name: 'RFC6052', cidr: '64:ff9b::/96', description: 'NAT64 Well-Known Prefix' },
  { name: 'RFC4291', cidr: '::ffff:0:0/96', description: 'IPv4-Mapped IPv6' },
  { name: 'RFC3056', cidr: '2002::/16', description: '6to4 Addressing' },
  { name: 'RFC6666', cidr: '100::/64', description: 'Discard-Only Address Block' },
  { name: 'RFC9637', cidr: '3fff::/20', description: 'Documentation' },
  { name: 'RFC7343', cidr: '2001:20::/28', description: 'ORCHIDv2' },
  { name: 'RFC9602', cidr: '5f00::/16', description: 'Segment Routing (SRv6) SIDs' },
];

// IPv4 classful ranges. Leading bits determine the class:
// Class A: 0xxx (0–127), Class B: 10xx (128–191), etc.
// Start/end as raw 32-bit integers for fast range checks.
export const CLASS_RANGES = [
  { class: 'A', range: '0.0.0.0 - 127.255.255.255', defaultPrefix: 8, start: 0x00000000, end: 0x7FFFFFFF },
  { class: 'B', range: '128.0.0.0 - 191.255.255.255', defaultPrefix: 16, start: 0x80000000, end: 0xBFFFFFFF },
  { class: 'C', range: '192.0.0.0 - 223.255.255.255', defaultPrefix: 24, start: 0xC0000000, end: 0xDFFFFFFF },
  { class: 'D', range: '224.0.0.0 - 239.255.255.255', defaultPrefix: null, start: 0xE0000000, end: 0xEFFFFFFF },
  { class: 'E', range: '240.0.0.0 - 255.255.255.255', defaultPrefix: null, start: 0xF0000000, end: 0xFFFFFFFF },
];
