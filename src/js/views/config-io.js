/*! © 2026 slashwhat. MIT License. */
// config-io.js — Save, load, and autosave operations.
// Handles JSON config files and localStorage autosave. Restoring a plan is
// always handed to the caller's restore coordinator, which decides whether a
// VLAN migration review is needed before anything replaces the working plan.

import { serializeForest } from '../core/config.js';
import { validateConfig } from '../core/config-validate.js';
import { showToast } from '../ui/toast.js';
import { downloadBlob } from '../ui/download.js';
import { AUTOSAVE_KEY } from '../ui/preferences.js';
import { markHeroSeen } from './hero-seen.js';
import { MAX_CONFIG_BYTES, encodeConfig } from '../core/config-limits.js';

const BACKUP_KEY = AUTOSAVE_KEY + '-prev';
const HASH_KEY = AUTOSAVE_KEY + '-hash';
// An unreadable autosave is parked here, where no later save overwrites it,
// so the promise that it was kept stays true after the user's next edit.
const CORRUPT_KEY = AUTOSAVE_KEY + '-corrupt';

// Re-warn about autosave failure every 5 minutes so users don't lose data.
const AUTOSAVE_REWARN_MS = 5 * 60 * 1000;
let lastAutosaveWarning = 0;

// FNV-1a 32-bit hash for autosave integrity checks.
// Not cryptographic — detects accidental corruption or extension tampering.
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

// --- Autosave ---

// The backup is a convenience; the current plan is the thing that must
// survive. When both copies cannot fit in the storage quota, drop the backup
// instead of letting its failure abort the save of the live plan.
function writeBackupCopy(prev) {
  try {
    localStorage.setItem(BACKUP_KEY, prev);
  } catch {
    localStorage.removeItem(BACKUP_KEY);
  }
}

// Growth can exhaust quota after the backup fits. Prefer a durable current plan,
// but put the recovery copy back if freeing its space still cannot save the edit.
function writeCurrentPlan(raw) {
  try {
    localStorage.setItem(AUTOSAVE_KEY, raw);
  } catch (error) {
    if (error.name !== 'QuotaExceededError') throw error;
    const backup = localStorage.getItem(BACKUP_KEY);
    if (!backup) throw error;
    localStorage.removeItem(BACKUP_KEY);
    try {
      localStorage.setItem(AUTOSAVE_KEY, raw);
    } catch (retryError) {
      localStorage.setItem(BACKUP_KEY, backup);
      throw retryError;
    }
  }
}

// localStorage full or unavailable — re-warn periodically so users
// don't unknowingly lose work.
function warnAutosaveFailed() {
  const now = Date.now();
  if (lastAutosaveWarning && now - lastAutosaveWarning <= AUTOSAVE_REWARN_MS) return;
  lastAutosaveWarning = now;
  showToast('Autosave failed \u2014 export your work to avoid data loss', 'warning');
}

// Keep a backup of the previous save so accidental destructive actions
// (delete tree + immediate autosave) don't permanently lose the prior state.
// A rejected or corrupt current save must never replace the recovery copy.
function backUpPreviousSave() {
  const prev = localStorage.getItem(AUTOSAVE_KEY);
  if (prev && parseAutosave(prev, localStorage.getItem(HASH_KEY))) writeBackupCopy(prev);
}

// Persist accepted edits across refreshes, retaining the latest nonempty plan
// before a final-section deletion clears the current autosave. Reports whether
// the plan itself was written separately from whether its hash also was, so
// the session can keep its baseline when only the auxiliary write failed.
export function autoSave(entries, colOrder, visibleCols, ds) {
  let written = false;
  let raw = null;
  try {
    if (entries.length) raw = encodeConfig(serializeForest(entries, colOrder, [...visibleCols], ds));
    backUpPreviousSave();
    // An old hash must not make a complete new plan look corrupt if the new hash exceeds quota.
    if (raw === null) {
      localStorage.removeItem(AUTOSAVE_KEY);
      written = true;
      localStorage.removeItem(HASH_KEY);
      return { written, raw, saved: true };
    }
    localStorage.removeItem(HASH_KEY);
    writeCurrentPlan(raw);
    written = true;
    localStorage.setItem(HASH_KEY, fnv1a(raw));
    return { written, raw, saved: true };
  } catch {
    warnAutosaveFailed();
    return written ? { written, raw, saved: false } : false;
  }
}

// A corrupt current save must not prevent trying the independent recovery copy.
function parseAutosave(raw, hash) {
  if (!raw) return null;
  try {
    if (hash && hash !== fnv1a(raw)) return null;
    const json = JSON.parse(raw);
    return validateConfig(json) ? null : json;
  } catch {
    return null;
  }
}

// Park an unreadable save where autosave cannot overwrite it. Storage may be
// full or blocked, so report whether the copy really exists before any
// message claims that it does.
function keepCorruptSave(raw) {
  try {
    localStorage.setItem(CORRUPT_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

// Tell the user what happened to an unreadable autosave, claiming a retained
// copy only when one was actually written.
function reportCorruptSave(recovered, kept) {
  const where = kept ? ` The unreadable save is kept in browser storage as "${CORRUPT_KEY}".` : '';
  const what = recovered
    ? 'Recovered the previous autosave; the latest save could not be loaded.'
    : 'Autosave could not be loaded.';
  showToast(what + where, 'warning', 10000);
}

// Find the newest readable autosave. Returns the validated plan with the
// exact stored text it came from (so recovery can offer the original bytes),
// or null when nothing usable is stored. Falls back to the backup copy when
// the current save is corrupt. Report the replaceable storage value separately
// because it can differ from the recovered file or survive a failed parse.
export function readAutosave(onBaseline = () => {}) {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (raw === null) return null;
    const current = parseAutosave(raw, localStorage.getItem(HASH_KEY));
    if (current) {
      onBaseline(raw);
      return { json: current, raw };
    }
    const backupRaw = localStorage.getItem(BACKUP_KEY);
    const backup = parseAutosave(backupRaw);
    const kept = keepCorruptSave(raw);
    reportCorruptSave(Boolean(backup), kept);
    if (kept || backup) onBaseline(raw);
    return backup ? { json: backup, raw: backupRaw } : null;
  } catch {
    showToast('Browser storage is unavailable. Use Save to keep your plan.', 'warning', 8000);
    return null;
  }
}

// --- Save / Load ---

// Trigger a JSON file download containing the serialized config.
export function saveConfig(entries, colOrder, visibleCols, ds) {
  if (entries.length === 0) {
    showToast('Nothing to save — add a subnet first', 'warning');
    return { error: { code: 'EMPTY', message: 'Nothing to save' } };
  }
  const json = serializeForest(entries, colOrder, [...visibleCols], ds);
  let raw;
  try {
    raw = encodeConfig(json);
  } catch (error) {
    showToast(error.message, 'error');
    return { error: { code: 'CAPACITY', message: error.message } };
  }
  downloadBlob(new Blob([raw], { type: 'application/json' }), 'slashwhat-config.json');
  showToast('Configuration saved', 'success');
  return { text: raw, filename: 'slashwhat-config.json' };
}

// Both file selection and page clients must pass the same UTF-8 and schema checks.
export function parseConfigText(text) {
  if (typeof text !== 'string') throw Error('Expected configuration JSON');
  if (text.length > MAX_CONFIG_BYTES || new TextEncoder().encode(text).length > MAX_CONFIG_BYTES) {
    throw Object.assign(Error('File too large (max 8 MiB)'), { code: 'CAPACITY' });
  }
  let json;
  try { json = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw Error('Invalid JSON file'); }
  const error = validateConfig(json);
  if (error) throw Error(error);
  return json;
}

// Preserve the original file for migration recovery, even when it contains a BOM.
function restoreFileText(text, file, restoreCandidate) {
  try { restoreCandidate(parseConfigText(text), file); }
  catch (error) { showToast(error.message, 'error'); }
}

// Read the picked file, refusing ones too large to be a plan before reading.
function readPickedFile(file, restoreCandidate) {
  if (file.size > MAX_CONFIG_BYTES) {
    showToast('File too large (max 8 MiB)', 'error');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => restoreFileText(reader.result, file, restoreCandidate);
  // Without this a failed read (file moved, permission revoked) ends in
  // silence and the user is left wondering whether Load did anything.
  reader.onerror = () => showToast('Could not read that file', 'error');
  reader.readAsText(file);
}

// Open a file picker and pass a previously saved config to the restore
// coordinator as restoreCandidate(json, file).
// The input must be in the DOM for Safari to reliably open the dialog.
export function loadConfig(restoreCandidate) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.style.display = 'none';
  document.body.appendChild(input);

  // Window focus may return before the picker delivers its selection. Only
  // picker completion events can safely remove the input without losing a file.
  input.addEventListener('cancel', () => input.remove(), { once: true });
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.remove();
    if (file) readPickedFile(file, restoreCandidate);
  });
  input.click();
}

// --- Load Example ---

// Fetch the bundled example config and pass it to the restore coordinator,
// giving new users a one-click demo of what a populated subnet plan looks like.
export function loadExample(restoreCandidate) {
  // Loading the demo counts as onboarding, even if the fetch later fails.
  markHeroSeen();
  fetch('example.json')
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    })
    .then(raw => {
      restoreFileText(raw, raw, restoreCandidate);
    })
    .catch(() => showToast('Failed to load example', 'error'));
}
