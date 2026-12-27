/*! © 2026 slashwhat. MIT License. */
// splitter-view.js — Orchestrator for splitter state and app-level wiring.
// Keeps mutable UI state in one place while delegating rendering, event
// wiring, and editing behavior to focused modules.

import { getEntries, clearForest, replaceForest } from '../core/forest.js';
import { getLeaves } from '../core/splitter.js';
import { DEFAULT_COLOR_CONFIG } from '../core/color-themes.js';
import { serializeForest, deserializeConfig } from '../core/config.js';
import { showToast } from '../ui/toast.js';
import { isSimpleMode } from '../ui/simple-mode.js';
import { createLayoutState, PAD_OPTS, ROW_FONT_OPTS, HDR_FONT_OPTS } from './layout-state.js';
import { readAutosave, autoSave, saveConfig, loadConfig, loadExample, parseConfigText } from './config-io.js';
import { exportCsv } from './csv-export.js';
import { initEventHandlers } from './event-wiring.js';
import { createSplitterTableRenderer } from './splitter-table-cycle.js';
import { createApplication } from '../api/application.js';
import { initGlobalEventHandlers } from './global-events.js';
import { formatOverlapWarning } from './warning-badges.js';
import { createConfigRestorer } from './config-restoration.js';
import { showVlanMigrationReview, showVlanRecovery, clearVlanRecovery, dismissVlanMigrationReview } from './vlan-migration.js';
import { createAutosaveSession } from './autosave-state.js';
let tableContainer;
let tableRenderer;
let actionController;
let autosaveSession;
const layout = createLayoutState();
const { colOrder, visibleCols, cellPad, rowFontSize, hdrFontSize } = layout;
const DEFAULT_RANGE_COL = { style: 'short', sep: ' to ' };
let rangeDisplay = { range: { ...DEFAULT_RANGE_COL }, usable: { ...DEFAULT_RANGE_COL } };
const DEFAULT_NUMBER_FMT = 'locale';
let numberDisplay = { ips: DEFAULT_NUMBER_FMT, hosts: DEFAULT_NUMBER_FMT };
const DEFAULT_NOTES_DISPLAY = { lines: '1', fontSize: 'normal' };
let notesDisplay = { ...DEFAULT_NOTES_DISPLAY };
let colorConfig = { ...DEFAULT_COLOR_CONFIG };
const DEFAULT_NAME_DISPLAY = { mode: 'manual' };
let nameDisplay = { ...DEFAULT_NAME_DISPLAY };
const DEFAULT_VLAN_DISPLAY = { template: '', presetName: '' };
let vlanDisplay = { ...DEFAULT_VLAN_DISPLAY };
let showTooltips = false;
let showWarnings = true;

// Hero state is stored in a mutable object so renderer and orchestrator share
// fade timing and dismissal behavior without hidden globals.
const heroState = { fadeTimer: null, heroFadeMs: 0, dismissed: false };

let application;

// Bundle display settings so persistence, rendering, and export stay in sync.
function getDisplaySettings() {
  return { rangeDisplay, numberDisplay, notesDisplay, colorConfig, nameDisplay, vlanDisplay, showWarnings, showTooltips, layout: layout.snapshot() };
}

// Resolve mutable layout objects at render time so loaded state cannot leave stale references.
function getLayoutSettings() {
  return { colOrder, visibleCols, cellPad, rowFontSize, hdrFontSize };
}

// Resolve current state for durable delegated handlers and centralize action scope.
function buildWireContext() {
  return {
    colOrder, visibleCols, colorConfig, vlanDisplay,
    rangeDisplay, numberDisplay, notesDisplay, nameDisplay,
    cellPad, PAD_OPTS, rowFontSize, ROW_FONT_OPTS, hdrFontSize, HDR_FONT_OPTS,
    api: application.api, dispatch: application.dispatch, showTooltips, showWarnings,
    onSubnetSubmit,
    getSnapshot: currentSnapshot,
    commitFull: (mutate, focus) => actionController.commit({
      mutate, request: { scope: 'full' }, focus,
    }),
    renderTree: forestId => actionController.renderOnly({ scope: 'tree', forestId }),
    setColorConfig: (v) => { colorConfig = v; },
    setNotesDisplay: (v) => { notesDisplay = v; },
    setShowTooltips: (v) => { showTooltips = v; },
    setShowWarnings: (v) => { showWarnings = v; },
  };
}

// Route all rendering through the stateful renderer that guards tree scope.
function renderTable(request = { scope: 'full' }) {
  return tableRenderer.render(request);
}

// Serialize current state into an undo snapshot for cross-feature consistency.
function currentSnapshot() {
  const state = serializeForest(getEntries(), colOrder, [...visibleCols], getDisplaySettings());
  delete state.exportedAt;
  state._runtimeLayout = {
    ...layout.snapshot(),
    showWarnings,
    showTooltips,
  };
  return JSON.stringify(state);
}

// Persist current state only after committed actions, never from rendering.
function persistCurrentState() {
  return autosaveSession.persist(() => autoSave(getEntries(), colOrder, [...visibleCols], getDisplaySettings()));
}

// Restore the exact same snapshot for undo, redo, and rejected transactions.
function restoreSnapshot(snapshot) {
  const json = JSON.parse(snapshot);
  applyState(deserializeConfig(json), json._runtimeLayout);
}

// History restoration bypasses mutation recording so undo does not create another action.
function performUndo() {
  return application.api.undo();
}

// Keep keyboard shortcuts on the same revision as direct clients.
function performRedo() {
  return application.api.redo();
}

// Warn about overlaps after the shared command has accepted the new section.
function onSubnetSubmit(subnet, sectionId = '', name = '') {
  const result = application.api.add({ cidr: subnet.toString(), sectionId, name });
  if (!result.success) {
    showToast(result.error.message, 'warning', 5000);
    return false;
  }
  if (result.conflicts.length && showWarnings) {
    showToast(formatOverlapWarning(subnet, result.conflicts), 'warning', 5000);
  }
  return true;
}

// Apply validated state without rendering so load and history choose their own lifecycle.
function applyState(c, runtimeLayout = null) {
  replaceForest(c.entries);
  layout.restore(c, runtimeLayout);
  applyDisplay(c);
  if (runtimeLayout) {
    if (runtimeLayout.showWarnings != null) showWarnings = runtimeLayout.showWarnings;
    if (runtimeLayout.showTooltips != null) showTooltips = runtimeLayout.showTooltips;
  }
}

// Reviewed display edits and file loads use the same live preferences.
function applyDisplay(c) {
  if (c.rangeDisplay) rangeDisplay = c.rangeDisplay;
  if (c.numberDisplay) numberDisplay = c.numberDisplay;
  if (c.notesDisplay != null) notesDisplay = c.notesDisplay;
  if (c.colorConfig != null) colorConfig = c.colorConfig;
  if (c.nameDisplay != null) nameDisplay = c.nameDisplay;
  if (c.vlanDisplay != null) vlanDisplay = c.vlanDisplay;
}

// Turn a validated saved plan into live state for the restore coordinator.
// An explicit file/example load is one undoable replacement action. Startup
// restoration is neither undoable nor re-saved, but shares the same rollback
// contract because restored defaults can push a plan over the size budget.
function applyRestoredPlan(json, startup) {
  const lifecycle = startup ? { recordUndo: false, save: false } : {};
  return actionController.commit({
    ...lifecycle,
    replacement: true, atomic: true,
    mutate: () => applyState(deserializeConfig(json)),
    request: { scope: 'full' },
  });
}

// Reset all persisted display/tree state while preserving the hero dismissal rule.
function resetAll() {
  if (!confirm('Remove all subnets and start fresh?')) {
    return { error: { code: 'CANCELLED', message: 'Reset cancelled' } };
  }
  application.clearHistory();
  const { changed } = actionController.commit({
    mutate: () => {
      clearForest();
      layout.reset();
      rangeDisplay = { range: { ...DEFAULT_RANGE_COL }, usable: { ...DEFAULT_RANGE_COL } };
      numberDisplay = { ips: DEFAULT_NUMBER_FMT, hosts: DEFAULT_NUMBER_FMT };
      notesDisplay = { ...DEFAULT_NOTES_DISPLAY };
      colorConfig = { ...DEFAULT_COLOR_CONFIG };
      nameDisplay = { ...DEFAULT_NAME_DISPLAY };
      vlanDisplay = { ...DEFAULT_VLAN_DISPLAY };
    },
    request: { scope: 'full' }, recordUndo: false, replacement: true,
  });
  return { changed };
}

// Treat mode changes as one full-layout action while preserving advanced choices.
function applyModeChange(wantSimple) {
  actionController.commit({
    mutate: () => layout.setMode(wantSimple),
    request: { scope: 'full' },
  });
  if (!wantSimple) showToast(
    'Advanced mode: column reorder/hide, Description, Notes, VLAN, '
    + 'Mask, Wildcard, Usable, Hosts columns, font & padding controls, '
    + 'column settings menus, and tree move arrows',
    'info', 5000
  );
}

// Called once from main.js. Wires controls, global shortcuts, unload guard,
// and restores autosaved state before first interaction.
export function initSplitterView() {
  if (application) return application.api;
  tableContainer = document.getElementById('splitter-table-container');
  tableContainer.setAttribute('aria-live', 'polite');
  // Only authorize replacement of the storage value observed during restoration.
  let initialRaw = null;
  const saved = readAutosave(raw => { initialRaw = raw; });
  autosaveSession = createAutosaveSession({
    initialRaw,
    onUnavailable: () => showToast('Autosave unavailable. Use Save to keep your plan.', 'warning', 8000),
    onConflict: () => showToast(
      'The stored plan differs from this tab. Autosave paused. Use Save to keep your work before reloading.',
      'warning', 15000
    ),
  });
  tableRenderer = createSplitterTableRenderer({
    tableContainer, getEntries, getDisplaySettings, getLayoutSettings,
    heroState, onSubnetSubmit,
  });
  // Keep one download implementation for browser buttons and direct clients.
  const saveCurrent = () => saveConfig(getEntries(), colOrder, [...visibleCols], getDisplaySettings());
  const exportCurrent = () => {
    const entries = getEntries();
    return exportCsv(entries, entries.flatMap(entry => getLeaves(entry.tree)),
      colOrder, visibleCols, getDisplaySettings());
  };
  // Copy untrusted objects through the file codec before starting a replacement.
  function importCurrent(input) {
    const text = typeof input === 'string' ? input : JSON.stringify(input);
    const json = parseConfigText(text);
    const accepted = restoration.begin()(json, text);
    if (restoration.reviewing) return { pending: 'review' };
    if (!accepted) return { error: { code: 'RECOVERY', message: 'Check the recovery notice' } };
    return {};
  }
  application = createApplication({
    files: { saveConfig: saveCurrent, exportCsv: exportCurrent, loadConfig: importCurrent, reset: resetAll },
    snapshot: currentSnapshot,
    applySettings: state => {
      if (state.layout) layout.restore(state);
      applyDisplay(state);
    },
    render: renderTable,
    persist: persistCurrentState,
    restore: restoreSnapshot,
    onRejected: message => showToast(message, 'warning', 5000),
  });
  actionController = application.controller;
  initEventHandlers(tableContainer, buildWireContext);

  const restoration = createConfigRestorer({
    snapshot: () => application.api.revision,
    session: autosaveSession,
    controller: actionController,
    apply: applyRestoredPlan,
    dismissReview: dismissVlanMigrationReview,
    persist: persistCurrentState,
    showReview: showVlanMigrationReview,
    showRecovery: showVlanRecovery,
    clearRecovery: clearVlanRecovery,
    saveCurrent,
    notice: message => showToast(message, 'warning', 10000),
    onLoaded: () => showToast('Configuration loaded', 'success'),
  });
  initGlobalEventHandlers({
    onSave: () => application.api.saveConfig(),
    onLoad: () => loadConfig(restoration.begin()),
    onExport: () => application.api.exportCsv(),
    onReset: () => application.api.reset(),
    onExample: () => loadExample(restoration.begin()),
    onUndo: performUndo,
    onRedo: performRedo,
    onFlush: () => actionController.flush(),
    canNavigate: () => !autosaveSession.isProtected(),
    onStorageChange: () => autosaveSession.check(),
    hasEntries: () => getEntries().length > 0,
    onModeToggle: wantSimple => applyModeChange(wantSimple),
    onThemeChange: () => actionController.renderOnly({ scope: 'full' }),
  });

  // Establish empty-state layout before a startup review captures its working revision.
  if (!getEntries().length && isSimpleMode()) layout.projectSimple();
  if (saved) restoration.begin(true)(saved.json, saved.raw);
  // A startup restore renders only when it is applied; a pending review or an
  // empty browser still needs the first paint.
  actionController.renderOnly({ scope: 'full' });
  return application.api;
}
