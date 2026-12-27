/*! © 2026 slashwhat. MIT License. */
// config-sanitize.js — Clamp a saved file's display settings to supported values.
// A plan's subnets are validated strictly, but display settings only decide
// how it looks, so an unknown or malformed value falls back to its default
// instead of rejecting the whole file. Pure logic, no DOM.

import { COLOR_MODES, THEMES, DEFAULT_COLOR_CONFIG } from './color-themes.js';
import { normalizeVlanTemplate } from './vlan-macro.js';

// Allowlists of the values the renderers understand.
const RANGE_STYLES = new Set(['short', 'shorter', 'full', 'tail', 'dots']);
const RANGE_SEPARATORS = new Set(['-', ' - ', '–', '—', ' to ', ' To ', ':', '_', ' ']);
const NUMBER_FORMATS = new Set(['locale', 'si', 'si1', 'raw']);
const NOTES_LINES = new Set(['1', '2', '3', 'all']);
const NOTES_SIZES = new Set(['normal', 'small', 'smallest']);
const NAME_MODES = new Set(['manual', 'automatic']);
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const DEFAULT_RANGE = { style: 'short', sep: ' to ' };

// Treat anything but a plain object as "no settings supplied".
function asObject(value) {
  return value && typeof value === 'object' ? value : {};
}

// Keep a value only if the renderers support it.
function oneOf(allowed, value, fallback) {
  return allowed.has(value) ? value : fallback;
}

// One range column's format and separator.
function sanitizeRangeColumn(raw) {
  const column = asObject(raw);
  return {
    style: oneOf(RANGE_STYLES, column.style, DEFAULT_RANGE.style),
    sep: oneOf(RANGE_SEPARATORS, column.sep, DEFAULT_RANGE.sep),
  };
}

// Range and Usable are formatted independently.
export function sanitizeRangeDisplay(raw) {
  const display = asObject(raw);
  return { range: sanitizeRangeColumn(display.range), usable: sanitizeRangeColumn(display.usable) };
}

// IPs and Hosts each choose a number format.
export function sanitizeNumberDisplay(raw) {
  const display = asObject(raw);
  return {
    ips: oneOf(NUMBER_FORMATS, display.ips, 'locale'),
    hosts: oneOf(NUMBER_FORMATS, display.hosts, 'locale'),
  };
}

// Notes preview height and font size.
export function sanitizeNotesDisplay(raw) {
  const display = asObject(raw);
  return {
    lines: oneOf(NOTES_LINES, display.lines, '1'),
    fontSize: oneOf(NOTES_SIZES, display.fontSize, 'normal'),
  };
}

// Colors end up inside style attributes, so the two alternating colors must
// be exactly two hex strings; anything else restores the default pair.
function sanitizeAltColors(raw) {
  const valid = Array.isArray(raw) && raw.length === 2
    && raw.every(color => typeof color === 'string' && HEX_COLOR.test(color));
  return valid ? [...raw] : [...DEFAULT_COLOR_CONFIG.altColors];
}

// Unknown modes or themes (e.g. from a newer version) fall back to defaults.
export function sanitizeColorConfig(raw) {
  const config = asObject(raw);
  const themes = new Set(THEMES.map(theme => theme.name));
  return {
    mode: oneOf(new Set(COLOR_MODES), config.mode, DEFAULT_COLOR_CONFIG.mode),
    theme: oneOf(themes, config.theme, DEFAULT_COLOR_CONFIG.theme),
    altColors: sanitizeAltColors(config.altColors),
  };
}

// Manual naming is the default because it never rewrites what the user typed.
export function sanitizeNameDisplay(raw) {
  return { mode: oneOf(NAME_MODES, asObject(raw).mode, 'manual') };
}

// The global VLAN template is validated as a string before this runs; only
// surrounding whitespace and a non-string preset name need tidying.
export function sanitizeVlanDisplay(raw) {
  const display = asObject(raw);
  return {
    template: normalizeVlanTemplate(display.template),
    presetName: typeof display.presetName === 'string' ? display.presetName : '',
  };
}
