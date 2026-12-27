/*! © 2026 slashwhat. MIT License. */
// global-events.js — One-time controls and lifecycle events outside the table.

import { initSimpleMode } from '../ui/simple-mode.js';
import { AUTOSAVE_KEY } from '../ui/preferences.js';
import { isTextEditingTarget, isSameTabInternalNavigation } from './navigation-guards.js';

let initialized = false;

// Keep document/window wiring out of the splitter state orchestrator so table
// architecture changes cannot accidentally duplicate global listeners.
export function initGlobalEventHandlers(callbacks) {
  if (initialized) return;
  initialized = true;
  document.getElementById('save-config-btn')?.addEventListener('click', callbacks.onSave);
  document.getElementById('load-config-btn')?.addEventListener('click', callbacks.onLoad);
  document.getElementById('export-csv-btn')?.addEventListener('click', callbacks.onExport);
  document.getElementById('reset-btn')?.addEventListener('click', callbacks.onReset);
  document.querySelector('.load-example-link')?.addEventListener('click', callbacks.onExample);
  if (callbacks.onThemeChange) {
    document.addEventListener('themechange', callbacks.onThemeChange);
  }

  document.addEventListener('keydown', event => {
    if (isTextEditingTarget(event.target)) return;
    const mod = event.metaKey || event.ctrlKey;
    if (!mod) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) { event.preventDefault(); callbacks.onUndo(); }
    else if (key === 'z' && event.shiftKey) { event.preventDefault(); callbacks.onRedo(); }
    else if (key === 'y') { event.preventDefault(); callbacks.onRedo(); }
  });

  let allowUnloadForNavigation = false;
  document.addEventListener('click', event => {
    if (!isSameTabInternalNavigation(event, location.origin)) return;
    allowUnloadForNavigation = true;
    setTimeout(() => { allowUnloadForNavigation = false; }, 0);
  });
  window.addEventListener('pageshow', () => { allowUnloadForNavigation = false; });
  // Warn as soon as a shared plan changes, while the write guard remains authoritative.
  window.addEventListener('storage', event => {
    if (event.key === AUTOSAVE_KEY || event.key === null) callbacks.onStorageChange?.();
  });
  window.addEventListener('focus', () => callbacks.onStorageChange?.());
  window.addEventListener('beforeunload', event => {
    callbacks.onFlush();
    // Paused or failed persistence makes even same-origin navigation destructive to manual work.
    const safeInternalNavigation = allowUnloadForNavigation && callbacks.canNavigate?.() !== false;
    if (safeInternalNavigation || !callbacks.hasEntries()) return;
    event.preventDefault();
    event.returnValue = '';
  });
  window.addEventListener('pagehide', callbacks.onFlush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') callbacks.onFlush();
  });

  initSimpleMode(callbacks.onModeToggle);
}
