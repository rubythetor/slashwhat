/*! © 2026 slashwhat. MIT License. */
// autosave-state.js — Guards the shared autosave against other tabs.
// A tab may write only the autosave version it restored or last wrote itself.
import { AUTOSAVE_KEY } from '../ui/preferences.js';

// Capture storage failures without turning optional persistence into a startup requirement.
function readStoredPlan() {
  return localStorage.getItem(AUTOSAVE_KEY);
}

// Use the startup reader's baseline so an unseen plan cannot be mistaken for our own.
export function createAutosaveSession({
  readCurrent = readStoredPlan,
  initialRaw,
  onConflict = () => {},
  onUnavailable = () => {},
} = {}) {
  let baseline = null;
  let stale = false;
  let paused = false;
  let failed = false;
  try {
    baseline = initialRaw === undefined ? readCurrent() : initialRaw;
  } catch { /* Only empty storage is safe to adopt after a failed read. */ }

  // Adopt whatever is stored as the version this tab is allowed to replace.
  function adoptBaseline(value) {
    baseline = value;
  }

  // Storage events are advisory; checking again at write time closes debounce/focus gaps.
  function check() {
    if (stale) return false;
    try {
      if (readCurrent() === baseline) return true;
    } catch {
      // A subsequent write could succeed even though the comparison failed.
      return false;
    }
    stale = true;
    onConflict();
    return false;
  }

  // Exit flushes must finish in this turn; queued lock callbacks can disappear on navigation.
  // A known own raw write remains our baseline even if its auxiliary hash later fails.
  function persist(work) {
    if (paused) return false;
    if (!check()) {
      if (!stale && !failed) onUnavailable();
      failed = true;
      return false;
    }
    const result = work();
    if (result?.written) {
      adoptBaseline(result.raw);
      failed = !result.saved;
      return result.saved;
    }
    if (result === false) {
      failed = true;
      return false;
    }
    try {
      adoptBaseline(readCurrent());
    } catch { /* Keep retrying storage failures. */ }
    failed = false;
    return true;
  }

  // Retain the baseline while review/recovery prevents any replacement write.
  function pause() {
    paused = true;
    return baseline;
  }

  // Neither a storage failure nor a stale tab may be cleared by accepting a dialog.
  function resume(expectedRaw) {
    try {
      const unchanged = baseline === expectedRaw && readCurrent() === expectedRaw;
      if (!unchanged || !check()) {
        check();
        return false;
      }
    } catch {
      return false;
    }
    paused = false;
    return true;
  }

  // Internal navigation is safe only while current work can still reach durable storage.
  function isProtected() {
    return paused || failed || !check();
  }

  return { check, persist, pause, resume, isProtected };
}
