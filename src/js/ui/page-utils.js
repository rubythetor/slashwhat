/*! © 2026 slashwhat. MIT License. */
// page-utils.js — Shared tabs and ambient decoration for secondary pages.
// Theme-toggle behavior lives in ui/theme.js so every page has one contract.

import { getAmbientThemeColors } from '../core/color-themes.js';
import { AUTOSAVE_KEY } from './preferences.js';

// Darken a hex color by a fraction (0–1) so accent colors stay visible
// on light-theme backgrounds, where full-brightness colors may wash out.
function darken(hex, amount) {
  const f = 1 - amount;
  return '#' + [1, 3, 5].map(i =>
    Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')
  ).join('');
}

// Wire the tab-switching delegated click handler on the single .tab-bar element.
// Clicking a .tab button shows its corresponding #panel-{tab} content panel.
export function initTabs() {
  document.querySelector('.tab-bar').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    document.querySelectorAll('.tab').forEach(t => {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    });
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    tab.setAttribute('aria-selected', 'true');
    document.getElementById('panel-' + tab.dataset.tab).classList.add('active');
  });
}

// Tint the floating ambient orbs with colors from whichever palette the user
// has active in the main app. Reads the autosave config from localStorage so
// secondary pages reflect the same visual theme without loading the app itself;
// the palettes come from the one shared theme table in core.
// Must be called after initTheme() so the light/dark check is accurate.
export function initAmbient() {
  let themeName = 'Pastel';
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (raw) {
      const cfg = JSON.parse(raw);
      const name = cfg && cfg.colorConfig && cfg.colorConfig.theme;
      if (name) themeName = name;
    }
  } catch (_) { /* use default */ }
  const colors = getAmbientThemeColors(themeName);

  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const accents = isLight ? colors.map(c => darken(c, 0.35)) : colors;

  const bg = document.querySelector('.ambient-bg');
  if (!bg) return;

  bg.style.setProperty('--ambient-c1', colors[0]);
  bg.style.setProperty('--ambient-c2', colors[1]);
  bg.style.setProperty('--ambient-c3', colors[2]);

  const root = document.documentElement;
  root.style.setProperty('--accent-c1', accents[0]);
  root.style.setProperty('--accent-c2', accents[1]);
  root.style.setProperty('--accent-c3', accents[2]);

  // Third orb injected as a real element; first two use CSS pseudo-elements.
  const orb = document.createElement('span');
  orb.className = 'ambient-orb';
  bg.appendChild(orb);

  // Dot wave — CSS background grid of theme-colored dots masked by a diagonal gradient.
  const wave = document.createElement('div');
  wave.className = 'dot-wave';
  bg.appendChild(wave);
}
