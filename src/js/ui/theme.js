/*! © 2026 slashwhat. MIT License. */
// theme.js — Dark/light theme toggle.
// Persists the user's choice when storage is available. New visitors use
// light, independent of OS settings, so the planning surface is predictable.

import { readPreference, writePreference } from './preferences.js';

const STORAGE_KEY = 'theme';
const DEFAULT_THEME = 'light';
const LOGO_SOURCES = {
  dark: 'img/logo-dark.png',
  light: 'img/logo-light.png',
};
let _theme = DEFAULT_THEME;
let toggleEl = null;

// Current theme value for callers that branch on dark/light (e.g. color assignment).
export function getTheme() {
  return _theme;
}

// Keep every brand mark readable without CSS filters that distort its colors.
export function getThemedLogoSource(theme = _theme) {
  return LOGO_SOURCES[theme] || LOGO_SOURCES.light;
}

// Update existing logos when the theme changes; newly rendered logos use the
// same source helper when they enter the DOM.
function updateThemedLogos(theme) {
  const source = getThemedLogoSource(theme);
  document.querySelectorAll('[data-theme-logo]').forEach(logo => {
    if (logo.getAttribute('src') !== source) logo.setAttribute('src', source);
  });
}

// Keep visible colors usable even if persistence is blocked, and notify the
// table renderer only when its dark/light color assignment may be stale.
export function setTheme(theme) {
  const nextTheme = theme === 'dark' ? 'dark' : DEFAULT_THEME;
  const changed = nextTheme !== _theme;
  _theme = nextTheme;
  document.documentElement.setAttribute('data-theme', nextTheme);
  updateThemedLogos(nextTheme);
  writePreference(STORAGE_KEY, nextTheme);
  if (toggleEl) {
    toggleEl.checked = nextTheme === 'dark';
    // Communicate current state to assistive technology.
    toggleEl.setAttribute('aria-checked', String(nextTheme === 'dark'));
  }
  if (changed) document.dispatchEvent(new Event('themechange'));
}

// Start each page from the saved valid choice or the same light default.
export function initTheme() {
  toggleEl = document.getElementById('theme-toggle');
  const stored = readPreference(STORAGE_KEY);
  setTheme(stored || DEFAULT_THEME);

  if (toggleEl) {
    toggleEl.addEventListener('change', () => {
      setTheme(toggleEl.checked ? 'dark' : 'light');
    });
  }
}
