/*! © 2026 slashwhat. MIT License. */
// splitter-table-cycle.js — Full and safe per-tree DOM rendering.

import { getThemeColors } from '../core/color-themes.js';
import { getTheme } from '../ui/theme.js';
import { renderInputRow, renderTableHeader, renderEmptyState } from './table-render.js';
import { renderTreeHeader, renderTreeDataRows } from './tree-rows.js';
import { wireHeroInput } from './hero-animation.js';
import { renderBelowTableControls } from './color-controls.js';
import { markHeroSeen, shouldRenderEmptyHero } from './hero-seen.js';
import { buildTableViewModel } from './table-view-model.js';
import { resolveRenderScope } from './render-scope.js';
import { escapeHtml } from '../ui/html-utils.js';

// Preserve form state only for full renders; tree renders never replace inputs.
function captureInputState(tableContainer) {
  const subnet = tableContainer.querySelector('.forest-input');
  const sid = tableContainer.querySelector('.forest-input-sid');
  const name = tableContainer.querySelector('.forest-input-name');
  const focused = document.activeElement;
  return {
    subnet: subnet?.value || '',
    sid: sid?.value || '',
    name: name?.value || '',
    focus: focused === subnet ? 'subnet' : focused === sid ? 'sid' : focused === name ? 'name' : null,
    focusKey: focused?.getAttribute?.('data-focus-key'),
  };
}

// Restore values after a structural render so typing is never lost to layout changes.
function restoreInputState(tableContainer, saved) {
  const inputs = {
    subnet: tableContainer.querySelector('.forest-input'),
    sid: tableContainer.querySelector('.forest-input-sid'),
    name: tableContainer.querySelector('.forest-input-name'),
  };
  for (const key of Object.keys(inputs)) {
    if (inputs[key]) inputs[key].value = saved[key];
  }
  if (saved.subnet && inputs.subnet) inputs.subnet.dispatchEvent(new Event('input', { bubbles: true }));
  const target = inputs[saved.focus];
  if (target) {
    target.focus();
    target.setSelectionRange(target.value.length, target.value.length);
  }
  if (saved.focusKey) restoreControlFocus(tableContainer, saved.focusKey);
}

// Structural changes replace buttons; keep keyboard users on the same action,
// or a related column action when hiding/restoring removes their original button.
function restoreControlFocus(container, key) {
  const controls = [...container.querySelectorAll('[data-focus-key]')];
  const exact = controls.find(control => control.getAttribute('data-focus-key') === key);
  const column = /^column-(?:hide|restore|left|right|settings)-(.+)$/.exec(key)?.[1];
  const related = column && controls.find(control =>
    control.getAttribute('data-focus-key').endsWith(`-${column}`));
  const target = exact || related || controls.find(control => control.getAttribute('data-focus-key') === 'column-reset');
  if (target) target.focus();
  else { container.setAttribute('tabindex', '-1'); container.focus(); }
}

// The fade length lives in CSS so the stylesheet stays the single source of
// truth; read it once and remember it, because both dismissal paths need it.
function heroFadeMs(heroState) {
  if (!heroState.heroFadeMs) {
    const declared = getComputedStyle(document.documentElement).getPropertyValue('--hero-fade-duration');
    heroState.heroFadeMs = parseFloat(declared) || 300;
  }
  return heroState.heroFadeMs;
}

// Create one stateful renderer so the previous view-model can guard scoped updates.
export function createSplitterTableRenderer({
  tableContainer,
  getEntries,
  getDisplaySettings,
  getLayoutSettings,
  heroState,
  onSubnetSubmit,
  onRendered = () => {},
}) {
  let currentModel = null;
  let renderVersion = 0;
  const stats = { full: 0, tree: 0 };

  // One tree's header plus its rows, shared by full and scoped renders so
  // both always produce identical markup for the same model.
  function treeRowsHtml(treeModel, entries, ds, layout, model) {
    const index = entries.findIndex(entry => entry.id === treeModel.entry.id);
    let html = renderTreeHeader(
      treeModel.entry,
      layout.colOrder,
      layout.visibleCols,
      model.globalMaxDepth,
      index === 0,
      index === entries.length - 1,
      ds,
      model.warnings
    );
    if (!treeModel.entry.collapsed) {
      html += renderTreeDataRows(
        treeModel, model.globalMaxDepth, layout.colOrder, layout.visibleCols, ds
      ).html;
    }
    return html;
  }

  // Wire the transient hero directly because it exists only during empty onboarding.
  function wireHero(layout) {
    const heroInput = tableContainer.querySelector('.hero-input');
    if (!heroInput) return;
    const dismissHero = wireHeroInput(heroInput, onSubnetSubmit);
    const inputBody = tableContainer.querySelector('.forest-input-body');
    inputBody?.querySelectorAll('input').forEach(input => {
      input.addEventListener('focus', () => {
        dismissHero();
        markHeroSeen();
        heroState.dismissed = true;
        const hero = tableContainer.querySelector('.empty-hero');
        if (hero) setTimeout(() => hero.remove(), heroFadeMs(heroState));
      }, { once: true });
    });
  }

  // Replace the whole table. A superseded render (the hero fade can delay
  // one) is dropped so it cannot paint over newer state.
  function fullRender(entries, ds, layout, model, version) {
    if (version !== renderVersion) return;
    const savedInput = captureInputState(tableContainer);
    // Scoped palette metadata lets Excel style the sheet without changing page appearance or mode.
    let html = `<table class="splitter-table" data-color-theme="${escapeHtml(ds.colorConfig.theme)}" aria-label="Subnet split results" style="--cell-pad-v:${layout.cellPad.value}px;--cell-pad-h:${layout.cellPad.value}px;--row-font-size:${layout.rowFontSize.value}rem;--header-font-size:${layout.hdrFontSize.value}rem">`;
    html += renderTableHeader(
      layout.colOrder, layout.visibleCols, model.globalMaxDepth,
      ds.colorConfig, ds.showTooltips
    );
    html += `<tbody class="forest-input-body">${renderInputRow(
      layout.colOrder, layout.visibleCols, model.globalMaxDepth
    )}</tbody>`;
    for (const treeModel of model.trees) {
      html += `<tbody class="forest-tree-body" data-forest-id="${escapeHtml(String(treeModel.entry.id))}">`;
      html += treeRowsHtml(treeModel, entries, ds, layout, model);
      html += '</tbody>';
    }
    html += '</table>';
    if (entries.length > 0) {
      html += renderBelowTableControls(ds.colorConfig, ds.showTooltips, ds.showWarnings);
    }
    if (shouldRenderEmptyHero(entries, heroState)) html += renderEmptyState();

    tableContainer.innerHTML = html;
    currentModel = model;
    restoreInputState(tableContainer, savedInput);
    wireHero(layout);
    stats.full++;
    onRendered('full');
  }

  // Replace a single tree's body, leaving the input row and every other
  // section — including any editor open in them — untouched.
  function treeRender(request, entries, ds, layout, model, body) {
    const treeModel = model.treeById.get(request.forestId);
    // Only restore a control that this scoped update actually replaces; an
    // editor or input in another section must keep its current focus.
    const focused = document.activeElement;
    const focusKey = body.contains(focused) ? focused?.getAttribute?.('data-focus-key') : null;
    body.innerHTML = treeRowsHtml(treeModel, entries, ds, layout, model);
    if (focusKey) restoreControlFocus(tableContainer, focusKey);
    currentModel = model;
    stats.tree++;
    onRendered('tree');
  }

  // Rebuild only one tree when global geometry is stable; otherwise use full render.
  function render(request = { scope: 'full' }) {
    renderVersion++;
    const version = renderVersion;
    if (heroState.fadeTimer) {
      clearTimeout(heroState.fadeTimer);
      heroState.fadeTimer = null;
    }

    const entries = getEntries();
    const ds = getDisplaySettings();
    const layout = getLayoutSettings();
    const colors = getThemeColors(ds.colorConfig.theme);
    document.documentElement.style.setProperty('--orb-c1', colors[0]);
    document.documentElement.style.setProperty('--orb-c2', colors[2]);
    const model = buildTableViewModel(
      entries, ds, layout.visibleCols, getTheme() === 'dark', { previousWarnings: currentModel?.warnings }
    );
    const body = request.scope === 'tree'
      ? tableContainer.querySelector(`.forest-tree-body[data-forest-id="${request.forestId}"]`)
      : null;
    const scope = resolveRenderScope(request, currentModel, model, Boolean(body));
    if (scope === 'tree') {
      treeRender(request, entries, ds, layout, model, body);
      return scope;
    }

    const existingHero = tableContainer.querySelector('.empty-hero');
    if (existingHero && entries.length > 0) {
      heroState.dismissed = true;
      // Reviewed changes need their rows mounted before subscribers mark them.
      if (request.immediate) {
        fullRender(entries, ds, layout, model, version);
        return 'full';
      }
      existingHero.classList.add('empty-hero--fading');
      heroState.fadeTimer = setTimeout(() => {
        heroState.fadeTimer = null;
        fullRender(entries, ds, layout, model, version);
      }, heroFadeMs(heroState));
      return 'full';
    }
    fullRender(entries, ds, layout, model, version);
    return 'full';
  }

  return { render, getStats: () => ({ ...stats }) };
}
