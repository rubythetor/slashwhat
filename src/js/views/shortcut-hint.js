/*! © 2026 slashwhat. MIT License. */
// shortcut-hint.js — Undo/redo shortcut hint shown below the table controls.

// Keyboard users need the platform's real modifier (\u2318 on Apple devices,
// Ctrl elsewhere) or the hint teaches a shortcut that does nothing.
export function renderShortcutHint() {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '\u2318' : 'Ctrl+';
  return `<div class="table-control-hint">UNDO <kbd>${mod}Z</kbd> REDO <kbd>${mod}Shift+Z</kbd></div>`;
}
