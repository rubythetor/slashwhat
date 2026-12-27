/*! © 2026 slashwhat. MIT License. */
// Browser storage is optional; privacy settings and quota limits must not
// interrupt planning in the current tab.

// The one storage key every page agrees on for the autosaved plan: the app
// writes it, other tabs watch it, and guide pages read its theme.
export const AUTOSAVE_KEY = 'slashwhat-autosave';

// Treat both localStorage access and its getter as fallible browser boundaries.
export function readPreference(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

// Tell callers whether persistence succeeded without making UI state depend on it.
export function writePreference(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
