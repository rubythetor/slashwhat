/*! © 2026 slashwhat. MIT License. */
// simple-mode.js — Simple/Advanced mode toggle.
// Persists the user's choice in localStorage so it survives page reloads.
// Sets a data-simple-mode attribute on <html> that CSS uses to hide
// advanced controls (column reorder, font/padding, settings popups).

import { readPreference, writePreference } from './preferences.js';

const MODE_KEY = 'slashwhat-simple-mode';
const ADV_STATE_KEY = 'slashwhat-advanced-state';
let _simple = false;
let _toggleEl = null;

// Whether simple mode is currently active.
export function isSimpleMode() {
  return _simple;
}

// Keep the visible mode and toggle consistent even when browser storage rejects writes.
export function setSimpleMode(simple) {
  _simple = simple;
  document.documentElement.setAttribute('data-simple-mode', String(simple));
  writePreference(MODE_KEY, String(simple));
  if (_toggleEl) {
    // checked = Advanced (knob right), unchecked = Simple (knob left)
    _toggleEl.checked = !simple;
  }
}

// Persist the user's advanced column/padding state so toggling back restores it.
export function saveAdvancedState(state) {
  writePreference(ADV_STATE_KEY, JSON.stringify(state));
}

// Corrupt or blocked preferences must not prevent using the default layout.
export function loadAdvancedState() {
  const raw = readPreference(ADV_STATE_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

// Keep every known column in the order even when restoring a legacy Simple-mode
// snapshot that recorded only its four visible columns.
export function completeColumnOrder(order, allKeys) {
  const requested = [];
  for (const key of Array.isArray(order) ? order : []) {
    if (allKeys.includes(key) && !requested.includes(key)) requested.push(key);
  }
  return [...requested, ...allKeys.filter(key => !requested.includes(key))];
}

// Start from a usable mode even for visitors who deny browser storage.
export function initSimpleMode(onToggle) {
  _toggleEl = document.getElementById('mode-toggle');
  const stored = readPreference(MODE_KEY);
  _simple = stored === 'true';
  document.documentElement.setAttribute('data-simple-mode', String(_simple));
  if (_toggleEl) {
    _toggleEl.checked = !_simple;
    _toggleEl.addEventListener('change', () => {
      const wantSimple = !_toggleEl.checked;
      onToggle(wantSimple);
    });
  }
}
