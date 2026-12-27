/*! © 2026 slashwhat. MIT License. */
// Display edits run on a detached plan. Reuse the file format's allowed
// values, but reject invalid choices instead of quietly loading defaults.
import { sanitizeColorConfig, sanitizeNumberDisplay, sanitizeRangeDisplay,
  sanitizeNotesDisplay } from '../core/config-sanitize.js';
import { KNOWN_COLS } from '../core/config-validate.js';

export const displayFields = 'layout? columns? colorMode? theme? altColors? ips? hosts? ' +
  'rangeStyle? rangeSeparator? usableStyle? usableSeparator? notesLines? notesSize? cellPad? rowFontSize? hdrFontSize?';

export const PAD_OPTS = { default: 3, min: 1, max: 12, step: 1 };
export const ROW_FONT_OPTS = { default: 0.875, min: 0.55, max: 1.25, step: 0.05 };
export const HDR_FONT_OPTS = { default: 0.975, min: 0.55, max: 1.75, step: 0.05 };
const sizes = {cellPad:PAD_OPTS, rowFontSize:ROW_FONT_OPTS, hdrFontSize:HDR_FONT_OPTS};

export const simpleCols = ['subnet','name','ips','join'];

// Preview and Planner both use the same hidden-column order in Simple mode.
export function simpleLayout(advanced) {
  const visibleCols = [...simpleCols];
  const hidden = [...KNOWN_COLS].filter(k => !visibleCols.includes(k));
  return {...advanced, visibleCols, cellPad:0, colOrder:[...visibleCols,...hidden]};
}

// Copy arrays before staging so callers cannot alter a reviewed command.
export function displayValue(key, value) {
  if (key === 'columns' || key === 'altColors') {
    if (!Array.isArray(value) || !value.every(v => typeof v === 'string')) throw Error('Expected strings for ' + key);
    return [...value];
  }
  if (Object.hasOwn(sizes,key)) {
    const {min,max} = sizes[key];
    if (!Number.isFinite(value) || value < min || value > max ||
      (key === 'cellPad' && !Number.isInteger(value))) throw Error('Invalid ' + key);
  } else if (typeof value !== 'string') throw Error('Expected string ' + key);
  return value;
}

// Keep hidden columns available and the structural Split/Join column last.
function advancedLayout(cmd, saved) {
  const next = {...saved};
  if (cmd.columns) {
    const keys = new Set(cmd.columns);
    if (keys.size !== cmd.columns.length || cmd.columns.at(-1) !== 'join' ||
      cmd.columns.some(k => !KNOWN_COLS.has(k))) throw Error('Use unique columns ending in join');
    next.visibleCols = cmd.columns;
    next.colOrder = [...cmd.columns.slice(0,-1), ...saved.colOrder.filter(k => !keys.has(k)), 'join'];
  }
  for (const key of Object.keys(sizes)) if (key in cmd) next[key] = cmd[key];
  return next;
}

// Simple mode temporarily projects four columns while preserving Advanced choices.
function changeLayout(cmd, plan) {
  const old = plan.layout;
  if (!old || (cmd.layout !== undefined && !['simple','advanced'].includes(cmd.layout))) throw Error('Invalid layout');
  const simpleMode = cmd.layout ? cmd.layout === 'simple' : old.simpleMode;
  const {advanced, simpleMode: wasSimple, ...current} = old;
  const next = advancedLayout(cmd, wasSimple ? advanced : current);
  if (simpleMode && (cmd.columns || Object.keys(sizes).some(key => key in cmd))) {
    throw Error('Choose advanced layout for columns and spacing');
  }
  const effective = simpleMode ? simpleLayout(next) : next;
  plan.layout = {...effective, simpleMode, advanced:next};
  plan.colOrder = effective.colOrder;
  plan.visibleCols = effective.visibleCols;
}

// Compare only supplied fields to avoid resetting unrelated user preferences.
function patch(before, updates, sanitize) {
  const next = {...before};
  for (const [key,value] of Object.entries(updates)) if (value !== undefined) next[key] = value;
  const valid = sanitize(next);
  for (const key of Object.keys(updates)) {
    if (updates[key] !== undefined && JSON.stringify(next[key]) !== JSON.stringify(valid[key])) {
      throw Error('Invalid display option ' + key);
    }
  }
  return valid;
}

// A single reviewed batch can set the display and edit the subnets it describes.
export function setDisplay(cmd, plan) {
  if (cmd.layout !== undefined || cmd.columns || Object.keys(sizes).some(key => key in cmd)) changeLayout(cmd,plan);
  plan.colorConfig = patch(plan.colorConfig,
    {mode:cmd.colorMode, theme:cmd.theme, altColors:cmd.altColors}, sanitizeColorConfig);
  plan.numberDisplay = patch(plan.numberDisplay, {ips:cmd.ips,hosts:cmd.hosts}, sanitizeNumberDisplay);
  plan.notesDisplay = patch(plan.notesDisplay, {lines:cmd.notesLines,fontSize:cmd.notesSize}, sanitizeNotesDisplay);
  const ranges = sanitizeRangeDisplay(plan.rangeDisplay);
  for (const key of ['range','usable']) {
    ranges[key] = patch(ranges[key], {style:cmd[key+'Style'],sep:cmd[key+'Separator']},
      value => sanitizeRangeDisplay({[key]:value})[key]);
  }
  plan.rangeDisplay = ranges;
  return {};
}
