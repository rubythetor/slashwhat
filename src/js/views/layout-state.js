/*! © 2026 slashwhat. MIT License. */
// Keep the Advanced layout independent from Simple mode's temporary projection.
import { COLUMN_DEFS } from './table-render-constants.js';
import { isSimpleMode, setSimpleMode, saveAdvancedState, loadAdvancedState, completeColumnOrder } from '../ui/simple-mode.js';

import { simpleCols, simpleLayout, PAD_OPTS, ROW_FONT_OPTS, HDR_FONT_OPTS } from '../api/display.js';
export { PAD_OPTS, ROW_FONT_OPTS, HDR_FONT_OPTS };
const keys = COLUMN_DEFS.map(c => c.key);
const defaults = COLUMN_DEFS.filter(c => c.defaultOn).map(c => c.key);

// Imported layout values must remain finite and within supported control bounds.
function size(value, options, allowZero = false) {
  return Number.isFinite(value) && value >= (allowZero ? 0 : options.min) && value <= options.max
    ? value : options.default;
}

// Mutable references stay stable for delegated handlers while snapshots are independent copies.
export function createLayoutState() {
  const colOrder = [...keys];
  const visibleCols = new Set(defaults);
  const cellPad = { value: PAD_OPTS.default };
  const rowFontSize = { value: ROW_FONT_OPTS.default };
  const hdrFontSize = { value: HDR_FONT_OPTS.default };
  let advanced = loadAdvancedState();

  // Copy effective choices before Simple mode hides them or history replaces them.
  function effective() {
    return { colOrder: [...colOrder], visibleCols: [...visibleCols], cellPad: cellPad.value,
      rowFontSize: rowFontSize.value, hdrFontSize: hdrFontSize.value };
  }

  // Normalize legacy/imported preferences so unknown columns cannot break rendering.
  function apply(state = {}) {
    colOrder.splice(0, colOrder.length, ...completeColumnOrder(state.colOrder, keys));
    const cols = Array.isArray(state.visibleCols) ? state.visibleCols.filter(k => keys.includes(k)) : defaults;
    visibleCols.clear();
    (cols.length ? cols : defaults).forEach(k => visibleCols.add(k));
    cellPad.value = size(state.cellPad, PAD_OPTS, true);
    rowFontSize.value = size(state.rowFontSize, ROW_FONT_OPTS);
    hdrFontSize.value = size(state.hdrFontSize, HDR_FONT_OPTS);
  }

  // Persist a copy but keep it in memory when browser storage is unavailable.
  function remember() {
    advanced = effective();
    saveAdvancedState(advanced);
  }

  // Simple is a projection, not a new Advanced preference.
  function projectSimple() {
    apply(simpleLayout(effective()));
  }

  // History includes both layouts so undoing a mode switch cannot erase hidden choices.
  function snapshot() {
    return { ...effective(), simpleMode: isSimpleMode(), advanced: isSimpleMode() ? advanced : effective() };
  }

  // Mode transitions are the only time effective Advanced choices become its saved baseline.
  function setMode(simple) {
    if (simple === isSimpleMode()) return;
    if (simple) remember();
    setSimpleMode(simple);
    if (simple) projectSimple();
    else apply(advanced || {});
  }

  // Restore explicit layout snapshots; legacy Simple files must not overwrite Advanced state.
  function restore(config, runtime) {
    const saved = runtime || config.layout;
    if (saved && typeof saved === 'object') {
      if (saved.advanced && typeof saved.advanced === 'object') advanced = saved.advanced;
      setSimpleMode(saved.simpleMode === true);
      apply(saved);
    } else if (!isSimpleMode() || config.visibleCols?.some(key => !simpleCols.includes(key))) {
      apply({ ...(isSimpleMode() ? advanced : effective()), colOrder: config.colOrder, visibleCols: config.visibleCols });
      remember();
    }
    if (isSimpleMode()) projectSimple();
    else remember();
  }

  // Reset replaces both layouts so old hidden settings cannot unexpectedly reappear.
  function reset() {
    apply();
    remember();
    if (isSimpleMode()) projectSimple();
  }

  apply(advanced || {});
  advanced = effective();
  return { colOrder, visibleCols, cellPad, rowFontSize, hdrFontSize, snapshot, setMode, restore, reset, projectSimple };
}
