/*! © 2026 slashwhat. MIT License. */
// color-controls.js — Color mode picker and theme picker UI.
// Renders the control strip below the table (next to padding) and
// wires up popup menus for mode selection, theme selection, and
// alternating-mode color pickers. Reuses popup helpers from header-menus.

import { COLOR_MODES, COLOR_MODE_LABELS, THEMES } from '../core/color-themes.js';
import { anchorAndShow, createOption, createSectionHeader, closeHeaderMenu } from './header-menus.js';
import { renderShortcutHint } from './shortcut-hint.js';

// --- HTML generation ---

// Share one native-button template so both font controls keep identical keyboard behavior.
function fontSizeControlHtml(prefix, label, extraClass = '') {
  return `<span class="table-control-group${extraClass ? ' ' + extraClass : ''}">`
    + `<button type="button" class="padding-btn ${prefix}-down" data-focus-key="${prefix}-down" title="Decrease ${label}" aria-label="Decrease ${label}">&minus;</button> `
    + label
    + ` <button type="button" class="padding-btn ${prefix}-up" data-focus-key="${prefix}-up" title="Increase ${label}" aria-label="Increase ${label}">+</button>`
    + ` <button type="button" class="padding-btn ${prefix}-reset" data-focus-key="${prefix}-reset" title="Reset ${label}" aria-label="Reset ${label}">\u21BA</button>`
    + '</span>';
}

// Keep display settings together below the table so users can tune it without leaving their work.
export function renderBelowTableControls(colorConfig, showTooltips, showWarnings = true) {
  return '<div class="table-below-controls">'
    + fontSizeControlHtml('hdr-font', 'HEADER FONT', 'control-hdr-font')
    + fontSizeControlHtml('row-font', 'ROW FONT', 'control-row-font')
    + '<span class="table-control-group control-padding">'
    + '<button type="button" class="padding-btn padding-down" data-focus-key="padding-down" title="Decrease padding" aria-label="Decrease padding">&minus;</button> '
    + 'PADDING'
    + ' <button type="button" class="padding-btn padding-up" data-focus-key="padding-up" title="Increase padding" aria-label="Increase padding">+</button>'
    + ' <button type="button" class="padding-btn padding-reset" data-focus-key="padding-reset" title="Reset padding" aria-label="Reset padding">\u21BA</button>'
    + '</span>'
    + `<button type="button" class="table-control-group tooltip-toggle-label" data-focus-key="show-tooltips" aria-pressed="${showTooltips}">TOOLTIPS<span class="control-value">${showTooltips ? 'On' : 'Off'}</span></button>`
    + `<button type="button" class="table-control-group warnings-toggle-label" data-focus-key="show-warnings" aria-pressed="${showWarnings}">WARNINGS<span class="control-value">${showWarnings ? 'On' : 'Off'}</span></button>`
    + renderColorControls(colorConfig)
    + '</div>'
    + renderShortcutHint();
}

// Expose only color choices relevant to the current mode, avoiding inert controls in tab order.
function renderColorControls(colorConfig) {
  const { mode, theme, altColors } = colorConfig;
  const modeLabel = COLOR_MODE_LABELS[mode] || mode;

  let html = '<button type="button" class="table-control-group color-mode-label" data-focus-key="color-mode" aria-haspopup="true">COLOR MODE'
    + `<span class="control-value">${modeLabel}</span></button>`;

  // Show theme label for modes that use the palette (not alternating —
  // alternating picks individual colors, not a whole theme).
  if (mode !== 'zebra' && mode !== 'none' && mode !== 'alternating') {
    html += '<button type="button" class="table-control-group color-theme-label" data-focus-key="color-theme" aria-haspopup="true">THEME'
      + `<span class="control-value">${theme}</span></button>`;
  }

  // Alternating mode: two clickable swatch buttons to pick colors.
  if (mode === 'alternating') {
    html += '<span class="table-control-group alt-color-pickers">';
    html += `<button type="button" class="alt-color-btn" data-alt-idx="0" data-focus-key="color-alt-0" style="background:${altColors[0]}" title="Color A" aria-label="Color A" aria-haspopup="true"></button>`;
    html += `<button type="button" class="alt-color-btn" data-alt-idx="1" data-focus-key="color-alt-1" style="background:${altColors[1]}" title="Color B" aria-label="Color B" aria-haspopup="true"></button>`;
    html += '</span>';
  }
  return html;
}

// --- Event wiring ---

// Wire font-size +/−/reset buttons. prefix is the CSS class prefix
// (e.g. '.row-font' matches '.row-font-up', '.row-font-down', '.row-font-reset').
export function attachFontSizeHandlers(container, prefix, getState, onChange) {
  container.addEventListener('click', (event) => {
    const up = event.target.closest(`${prefix}-up`);
    const down = event.target.closest(`${prefix}-down`);
    const reset = event.target.closest(`${prefix}-reset`);
    if (!up && !down && !reset) return;
    const { size, opts } = getState();
    onChange(() => {
      if (up && size.value < opts.max) size.value = Math.round((size.value + opts.step) * 100) / 100;
      else if (down && size.value > opts.min) size.value = Math.round((size.value - opts.step) * 100) / 100;
      else if (reset && size.value !== opts.default) size.value = opts.default;
    });
  });
}

// Wire padding up/down/reset buttons inside the below-table control strip.
export function attachPaddingHandlers(container, getState, onChange) {
  container.addEventListener('click', (event) => {
    const up = event.target.closest('.padding-up');
    const down = event.target.closest('.padding-down');
    const reset = event.target.closest('.padding-reset');
    if (!up && !down && !reset) return;
    const { padding, opts } = getState();
    onChange(() => {
      if (up && padding.value < opts.max) padding.value += opts.step;
      else if (down && padding.value > opts.min) padding.value -= opts.step;
      else if (reset && padding.value !== opts.default) padding.value = opts.default;
    });
  });
}

// Attach click handlers to the color control elements. onChange is called
// with the updated colorConfig whenever the user changes a setting.
export function attachColorControlHandlers(container, getColorConfig, onChange) {
  container.addEventListener('click', (event) => {
    const modeLabel = event.target.closest('.color-mode-label');
    const themeLabel = event.target.closest('.color-theme-label');
    const altButton = event.target.closest('.alt-color-btn');
    if (!modeLabel && !themeLabel && !altButton) return;
    event.stopPropagation();
    const colorConfig = getColorConfig();
    if (modeLabel) showModeMenu(modeLabel, colorConfig, onChange);
    else if (themeLabel) showThemeMenu(themeLabel, colorConfig, onChange);
    else showAltColorPicker(altButton, parseInt(altButton.dataset.altIdx, 10), colorConfig, onChange);
  });
}

// Wire paint bucket click delegation on a parent container (typically the
// table wrapper). Separated from attachColorControlHandlers because buckets
// live inside the table body, not the below-table control strip.
export function attachBucketHandlers(container, onBucketClick) {
  container.addEventListener('click', (e) => {
    const bucket = e.target.closest('.color-bucket');
    if (!bucket) return;
    e.stopPropagation();
    onBucketClick(bucket, bucket.dataset.nodeId);
  });
}

// Show a popup for selecting the manual-mode row color. Reuses the same
// theme-row layout as the theme picker so the user sees every palette
// with individually clickable swatches.
export function showManualColorPicker(anchor, nodeId, colorConfig, currentColor, onPick) {
  closeHeaderMenu();
  const menu = document.createElement('div');
  menu.className = 'range-style-menu';
  menu.appendChild(createSectionHeader('Pick Color'));

  buildThemeRows(menu, {
    currentColor,
    onSwatchClick: (color) => { onPick(nodeId, color); closeHeaderMenu(); },
  });

  // Clear row at the bottom to remove the custom color.
  const clearRow = document.createElement('button');
  clearRow.type = 'button';
  clearRow.className = 'theme-picker-row color-clear-row';
  const clearName = document.createElement('span');
  clearName.className = 'theme-picker-name';
  clearName.textContent = 'Clear';
  const clearIcon = document.createElement('span');
  clearIcon.className = 'color-swatch-clear-inline';
  clearIcon.textContent = '\u2715';
  clearRow.appendChild(clearName);
  clearRow.appendChild(clearIcon);
  clearRow.addEventListener('click', (e) => {
    e.stopPropagation();
    onPick(nodeId, null);
    closeHeaderMenu();
  });
  menu.appendChild(clearRow);

  anchorAndShow(menu, anchor);
}

// --- Shared theme-row builder ---

// Share palette presentation so full-theme and individual-color pickers stay visually consistent. Two modes:
//   onRowClick(themeName) — whole row selects a theme (theme picker)
//   onSwatchClick(color)  — each swatch is individually clickable (manual picker)
// activeTheme highlights the current theme row; currentColor highlights
// the matching swatch with a border.
function buildThemeRows(menu, { activeTheme, currentColor, onRowClick, onSwatchClick }) {
  for (const theme of THEMES) {
    const row = document.createElement(onRowClick ? 'button' : 'div');
    row.className = 'theme-picker-row' + (activeTheme === theme.name ? ' active' : '');
    if (onRowClick) {
      row.type = 'button';
      row.setAttribute('aria-pressed', String(activeTheme === theme.name));
      row.addEventListener('click', (e) => { e.stopPropagation(); onRowClick(theme.name); });
    }

    const name = document.createElement('span');
    name.className = 'theme-picker-name';
    name.textContent = theme.name;
    row.appendChild(name);

    const swatches = document.createElement('span');
    swatches.className = 'theme-picker-swatches';
    for (const [idx, c] of theme.colors.entries()) {
      const sw = document.createElement(onSwatchClick ? 'button' : 'span');
      sw.className = 'theme-picker-swatch' + (currentColor === c ? ' active' : '');
      sw.style.background = c;
      if (onSwatchClick) {
        sw.type = 'button';
        sw.setAttribute('aria-label', `${theme.name} color ${idx + 1}`);
        sw.setAttribute('aria-pressed', String(currentColor === c));
        sw.classList.add('theme-picker-swatch-clickable');
        sw.addEventListener('click', (e) => { e.stopPropagation(); onSwatchClick(c); });
      }
      swatches.appendChild(sw);
    }
    row.appendChild(swatches);

    menu.appendChild(row);
  }
}

// --- Popup menus ---

// Mode picker popup — lists every color mode with the current one highlighted.
function showModeMenu(anchor, colorConfig, onChange) {
  closeHeaderMenu();
  const menu = document.createElement('div');
  menu.className = 'range-style-menu';
  menu.appendChild(createSectionHeader('Color Mode'));

  for (const mode of COLOR_MODES) {
    const label = COLOR_MODE_LABELS[mode];
    menu.appendChild(createOption(label, '', mode === colorConfig.mode, () => {
      onChange({ ...colorConfig, mode });
      closeHeaderMenu();
    }));
  }

  anchorAndShow(menu, anchor);
}

// Theme picker popup — shows all themes with name and 8 color swatches.
// Clicking the row selects the whole theme.
function showThemeMenu(anchor, colorConfig, onChange) {
  closeHeaderMenu();
  const menu = document.createElement('div');
  menu.className = 'range-style-menu';
  menu.appendChild(createSectionHeader('Theme'));

  buildThemeRows(menu, {
    activeTheme: colorConfig.theme,
    onRowClick: (themeName) => {
      onChange({ ...colorConfig, theme: themeName });
      closeHeaderMenu();
    },
  });

  anchorAndShow(menu, anchor);
}

// Alternating color picker — reuses the theme-row layout so the user
// sees every palette and can pick any individual color.
function showAltColorPicker(anchor, idx, colorConfig, onChange) {
  closeHeaderMenu();
  const menu = document.createElement('div');
  menu.className = 'range-style-menu';
  menu.appendChild(createSectionHeader(`Color ${idx === 0 ? 'A' : 'B'}`));

  buildThemeRows(menu, {
    currentColor: colorConfig.altColors[idx],
    onSwatchClick: (color) => {
      const newAlt = [...colorConfig.altColors];
      newAlt[idx] = color;
      onChange({ ...colorConfig, altColors: newAlt });
      closeHeaderMenu();
    },
  });

  anchorAndShow(menu, anchor);
}
