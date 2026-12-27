/*! © 2026 slashwhat. MIT License. */
// vlan-macro.js — Parser and evaluator for VLAN Macro Language (VML).
// Pure logic, no DOM. VML expressions let users define VLAN IDs from
// subnet properties: octets, prefix length, section ID, and sequences.
//
// Token types:
//   {o1}–{o4}        IPv4 octets from the subnet's network address
//   {mask}            CIDR prefix length
//   {id}              Section ID parsed as integer
//   {seq Start:Step}  Sequential generator: Start + Step * leafIndex
// Operators: * (multiply), + (add), - (subtract)
// Adjacent tokens with no operator are concatenated as strings.
// Literals: bare integers

// Reserved VLAN IDs (FDDI/Token Ring) — produce warnings, not errors.
const RESERVED_VLANS = new Set([1002, 1003, 1004, 1005]);

// Preset macros covering common VLAN assignment patterns.
export const VLAN_PRESETS = [
  { name: 'Third Octet',    template: '{o3}',              description: '{o3}' },
  { name: 'Site + Octet',   template: '{id}*100+{o3}',    description: '{id}*100+{o3}' },
  { name: 'Site Offset',    template: '{id}+{o3}',        description: '{id}+{o3}' },
  { name: 'Sequential',     template: '{seq 100:1}',      description: '{seq 100:1}' },
  { name: 'Octet Base 100', template: '{o3}+100',          description: '{o3}+100' },
  { name: 'Fourth Octet',   template: '{o4}+{mask}',      description: '{o4}+{mask}' },
];

// --- Tokenizer ---

// Regex to match VML tokens: variables, generators, operators, literals.
// Octet variables support optional digit-slicing modifiers (l, ll, r, rr).
const TOKEN_RE = /\{(o[1-4])(?:\s*(l{1,2}|r{1,2}))?\}|\{(mask|id)\}|\{seq\s+(\d+):(\d+)\}|([*+\-])|(\d+)/g;

// Text the grammar does not recognise (e.g. `{o3` or `o3}`) must stay
// visible to the validator rather than be silently skipped, so it becomes
// a token of its own. Whitespace between tokens is not an error.
function invalidToken(skipped) {
  return /\S/.test(skipped) ? [{ type: 'invalid', raw: skipped.trim() }] : [];
}

// Turn one regex match into its token. Literals keep their raw text because
// leading zeros matter when adjacent tokens are concatenated.
function tokenFromMatch(match) {
  if (match[1]) return { type: 'var', value: match[1], modifier: match[2] || null };
  if (match[3]) return { type: 'var', value: match[3] };
  if (match[4] !== undefined) {
    return { type: 'gen', value: 'seq', start: parseInt(match[4], 10), step: parseInt(match[5], 10) };
  }
  if (match[6]) return { type: 'op', value: match[6] };
  return { type: 'lit', value: parseInt(match[7], 10), raw: match[7] };
}

// Parse a VML template string into an array of token objects.
// Returns [{type, value, ...}] where type is 'var'|'gen'|'op'|'lit', plus
// an 'invalid' token for every stretch of unrecognised text.
export function parseVlanMacro(template) {
  if (!template || typeof template !== 'string') return [];

  const tokens = [];
  let lastEnd = 0;
  for (const match of template.matchAll(TOKEN_RE)) {
    tokens.push(...invalidToken(template.slice(lastEnd, match.index)), tokenFromMatch(match));
    lastEnd = match.index + match[0].length;
  }
  tokens.push(...invalidToken(template.slice(lastEnd)));
  return tokens;
}

// Empty overrides must inherit even when entered as spaces or restored from old files.
export function normalizeVlanTemplate(template) {
  return typeof template === 'string' ? template.trim() : '';
}

// Share structural grammar between editor drafts, imports and direct evaluation.
function syntaxError(tokens) {
  const malformed = tokens.some(token => token.type === 'invalid');
  if (malformed || !tokens.length || tokens[0].type === 'op' || tokens.at(-1).type === 'op') {
    return 'Invalid syntax. Use brace variables such as {o3} and +, - or *.';
  }
  if (tokens.some((token, index) => token.type === 'op' && tokens[index - 1]?.type === 'op')) {
    return 'Invalid syntax. Put a value between operators.';
  }
  return null;
}

// Reject malformed drafts before committing, independently of per-subnet result warnings.
export function validateVlanTemplate(template) {
  if (!normalizeVlanTemplate(template)) return null;
  return syntaxError(parseVlanMacro(template));
}

// --- Evaluator ---

// Human-readable labels for error messages when a variable is NaN.
const VAR_ERROR = {
  o1: '{o1}: no octets (IPv6?)', o2: '{o2}: no octets (IPv6?)',
  o3: '{o3}: no octets (IPv6?)', o4: '{o4}: no octets (IPv6?)',
  id: '{id}: set a section ID in the # field', mask: '{mask}: no prefix',
};

// Extract a subset of digits from a number (for octet digit-slicing modifiers).
function sliceDigits(value, modifier) {
  const s = String(value);
  switch (modifier) {
    case 'r':  return parseInt(s.slice(-1), 10);
    case 'rr': return parseInt(s.slice(-2), 10);
    case 'l':  return parseInt(s.slice(0, 1), 10);
    case 'll': return parseInt(s.slice(0, 2), 10);
    default:   return value;
  }
}

// Resolve a single token to its numeric value given a context.
// Keep invalid numeric context visible so it cannot silently assign row zero's VLAN.
function resolveToken(token, ctx) {
  switch (token.type) {
    case 'var': {
      const map = { o1: ctx.o1, o2: ctx.o2, o3: ctx.o3, o4: ctx.o4, mask: ctx.mask, id: ctx.id };
      const v = map[token.value];
      if (typeof v === 'number' && isNaN(v)) {
        const code = token.value === 'id' ? 'missing-id' : 'ipv4-only';
        return { val: NaN, err: VAR_ERROR[token.value], code };
      }
      const final = token.modifier ? sliceDigits(v, token.modifier) : v;
      return { val: final, str: String(final) };
    }
    case 'gen': {
      const index = ctx.leafIndex ?? 0;
      const product = token.step * index;
      if (![token.start, token.step, index, product].every(Number.isSafeInteger)) return { err: 'Integer precision limit exceeded', code: 'precision' };
      const v = token.start + product;
      return { val: v, str: String(v) };
    }
    case 'lit':
      return { val: token.value, str: token.raw || String(token.value) };
    default:
      return { val: NaN, err: 'Unknown token', code: 'syntax' };
  }
}

// Evaluate a parsed token array with a context object.
// Left-to-right accumulator: adjacent tokens concat, explicit * / + / -.
// Consistent machine codes let migration compare meaning without depending on wording.
function failure(code, error, value = null) {
  return { value, valid: false, code, error };
}

// Evaluation follows each boundary, including implicit concatenation, in source order.
export function evaluateVlan(tokens, ctx) {
  if (!tokens?.length) return failure('empty', 'Empty or invalid template');
  const syntax = syntaxError(tokens);
  if (syntax) return failure('syntax', syntax);
  let accStr = '';
  let acc = null;
  let op = null;
  for (const token of tokens) {
    if (token.type === 'op') { op = token.value; continue; }
    const resolved = resolveToken(token, ctx);
    if (resolved.err) return failure(resolved.code, resolved.err);
    if (!Number.isSafeInteger(resolved.val)) return failure('precision', 'Integer precision limit exceeded');
    if (acc === null) { acc = resolved.val; accStr = resolved.str; continue; }
    if (!op) {
      accStr += resolved.str;
      acc = Number(accStr);
    } else {
      if (op === '*') acc *= resolved.val;
      if (op === '+') acc += resolved.val;
      if (op === '-') acc -= resolved.val;
      accStr = String(acc);
    }
    if (!Number.isSafeInteger(acc)) return failure('precision', 'Integer precision limit exceeded');
    op = null;
  }
  if (acc < 1 || acc > 4094) return failure('range', `VLAN ${acc} out of range (1–4094)`, acc);
  if (RESERVED_VLANS.has(acc)) {
    return { value: acc, valid: true, warning: true, code: 'reserved', error: `VLAN ${acc} is reserved (FDDI/Token Ring)` };
  }
  return { value: acc, valid: true };
}

// Build context from subnet data and evaluate a template in one call.
// Preserve invalid indices for evaluation instead of treating NaN as row zero.
export function computeVlan(template, subnet, sectionId, leafIndex) {
  template = normalizeVlanTemplate(template);
  const parsed = parseVlanMacro(template);

  let o1 = NaN, o2 = NaN, o3 = NaN, o4 = NaN;
  if (subnet.isIPv4) {
    const octets = subnet.network.toArray();
    [o1, o2, o3, o4] = octets;
  }

  const ctx = {
    o1, o2, o3, o4,
    mask: subnet.prefix,
    // parseInt would accept the "12" in "12abc"; a section ID from a loaded
    // file must be wholly decimal or the row is flagged as having no ID.
    id: /^\d+$/.test(sectionId ?? '') ? Number(sectionId) : NaN,
    leafIndex: leafIndex ?? 0,
  };

  const result = evaluateVlan(parsed, ctx);
  result.template = template;
  return result;
}
