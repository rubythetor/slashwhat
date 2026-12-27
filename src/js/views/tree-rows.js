/*! © 2026 slashwhat. MIT License. */
// tree-rows.js — HTML generation for per-tree rows: section headers and
// data rows. Extracted from table-render.js to keep files under 300 lines.
// The tree header shows the root subnet with collapse/move/delete controls.
// Data rows show one leaf per row with per-column cell content and join bars.

import { renderCellContent, formatCellValue } from './table-render.js';
import { escapeHtml } from '../ui/html-utils.js';
import { renderJoinCells } from './join-render.js';
import { warningBadge, overlapTooltip, subnetTooltip } from './warning-badges.js';

// Relative luminance per WCAG formula — decides whether a background
// color needs light or dark foreground text for contrast.
function hexLuminance(hex) {
  if (!hex || hex.length < 7) return 0.5;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const lin = (c) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

// Render a tree header row that mirrors the data columns, populated
// with the root subnet's values. Move arrows and collapse chevron
// sit in the left margin; the delete button sits in the right margin.
export function renderTreeHeader(entry, colOrder, visibleCols, globalMaxDepth, isFirst, isLast, ds, warnings = null) {
  const { rangeDisplay, numberDisplay, notesDisplay } = ds;
  const s = entry.tree.subnet;
  // Escape even validated identities so alternate callers cannot inject markup.
  const fid = escapeHtml(String(entry.id));
  const hasOverlap = warnings && warnings.overlappingIds.has(entry.id);
  const chevronCls = entry.collapsed ? 'tree-header-chevron collapsed' : 'tree-header-chevron';

  const cells = [];
  let firstCellIdx = -1;

  for (const key of colOrder) {
    if (!visibleCols.has(key)) continue;

    if (key === 'join') {
      for (let d = 0; d < globalMaxDepth; d++) {
        cells.push({ classes: 'tree-header-cell', html: '' });
      }
      continue;
    }

    // Pure format columns use shared formatter — avoids duplicating
    // range/number logic that already lives in table-render.js.
    let content = formatCellValue(key, s, rangeDisplay, numberDisplay);
    if (content === null) {
      content = '';
      switch (key) {
        case 'subnet': {
          const overlapBadge = hasOverlap ? warningBadge(overlapTooltip(entry, warnings.relatedEntries(entry.id))) : '';
          const rfcTip = warnings && warnings.showTooltips ? ` title="${escapeHtml(subnetTooltip(s))}"` : '';
          content = `${overlapBadge}<strong${rfcTip}>${escapeHtml(s.toString())}</strong>`;
          break;
        }
        case 'name': {
          // Section header shows optional numeric ID + entry.name inline.
          // Two separate click targets so each can be edited independently.
          const sid = escapeHtml(entry.sectionId ?? '');
          const nv = escapeHtml(entry.name ?? '');
          const sidHtml = sid
            ? `<span class="header-sid-text" data-forest-id="${fid}" tabindex="0" role="button">${sid}</span>`
            : `<span class="header-sid-text header-sid-placeholder" data-forest-id="${fid}" tabindex="0" role="button">#</span>`;
          const sep = sid ? ' \u2014 ' : '';
          const nameHtml = `<span class="header-name-text" data-forest-id="${fid}" tabindex="0" role="button">${nv || '<span class="name-placeholder">name</span>'}</span>`;
          content = sidHtml + sep + nameHtml;
          break;
        }
        case 'desc': {
          const dv = escapeHtml(entry.description ?? '');
          content = `<span class="header-desc-text" data-forest-id="${fid}" tabindex="0" role="button">${dv || '<span class="desc-placeholder">description</span>'}</span>`;
          break;
        }
        case 'notes': {
          const nv = entry.notes ?? '';
          const nd = notesDisplay || {};
          const lineCls = nd.lines === '2' ? ' notes-2line' : nd.lines === '3' ? ' notes-3line' : nd.lines === 'all' ? '' : ' notes-1line';
          const escapedNv = escapeHtml(nv);
          content = `<span class="header-notes-text${lineCls}" data-forest-id="${fid}" data-focus-key="section-notes-${fid}" tabindex="0" role="button">${escapedNv || '<span class="notes-placeholder">notes</span>'}</span>`;
          break;
        }
        case 'vlan': {
          // Show a scope label instead of the raw macro formula —
          // "local" when the section has its own template, "global"
          // when inheriting, empty when unset.  The actual formula
          // is available as a tooltip on hover.
          const globalTpl = ds.vlanDisplay?.template || '';
          const sectionTpl = entry.vlanTemplate || '';
          const effectiveTpl = sectionTpl || globalTpl;
          const inherited = !sectionTpl && !!globalTpl;
          const cls = inherited ? ' vlan-inherited' : '';
          const label = sectionTpl ? 'local' : inherited ? 'global' : '';
          const tip = effectiveTpl ? ` title="${escapeHtml(effectiveTpl)}"` : '';
          content = `<span class="header-vlan-text${cls}" data-forest-id="${fid}" tabindex="0" role="button"${tip}>${label}</span>`;
          break;
        }
      }
    }

    // Keep section actions inside a reserved first-cell gutter so wide tables can scroll them.
    let marginHtml = '';
    let extraCls = '';
    if (firstCellIdx === -1) {
      const upDis = isFirst ? ' disabled' : '';
      const dnDis = isLast ? ' disabled' : '';
      marginHtml =
        `<span class="tree-header-arrows">` +
          `<button class="tree-header-arrow" data-action="move-up" data-forest-id="${fid}" data-focus-key="section-up-${fid}" title="Move up" aria-label="Move section up"${upDis}>&#9650;</button>` +
          `<button class="tree-header-arrow" data-action="move-down" data-forest-id="${fid}" data-focus-key="section-down-${fid}" title="Move down" aria-label="Move section down"${dnDis}>&#9660;</button>` +
        `</span>` +
        `<button class="${chevronCls}" data-action="collapse" data-forest-id="${fid}" data-focus-key="section-collapse-${fid}" title="Collapse/expand" aria-label="Collapse or expand section">&#9654;</button>`;
      extraCls = ' tree-header-first-cell';
      firstCellIdx = cells.length;
    }

    let colCls = '';
    if (key === 'notes') {
      const nd = notesDisplay || {};
      const sizeCls = nd.fontSize === 'small' ? ' notes-size-small' : nd.fontSize === 'smallest' ? ' notes-size-smallest' : '';
      colCls = ` notes-cell${sizeCls}`;
    }
    cells.push({ classes: `tree-header-cell${extraCls}${colCls}`, html: marginHtml + content });
  }

  // The delete button rides in whichever cell ends the row. A layout with
  // no visible columns has no cell to host it; skip rather than throw so one
  // bad layout cannot break every later render.
  const last = cells[cells.length - 1];
  if (last) {
    last.classes += ' tree-header-last-cell';
    last.html = `<button class="tree-header-delete" data-action="delete" data-forest-id="${fid}" title="Delete tree" aria-label="Delete section">&#10005;</button>` + last.html;
  }

  const overlapCls = hasOverlap ? ' tree-header-overlap' : '';
  let html = `<tr class="tree-header-row${overlapCls}" data-forest-id="${fid}">`;
  html += cells.map(cell => `<td class="${cell.classes}">${cell.html}</td>`).join('');
  html += '</tr>';
  return html;
}

// The manual-color swatch for one row. A native button keeps each palette
// reachable in the row's normal Tab order.
function colorBucketHtml(leaf) {
  const swatchBg = leaf.color || 'var(--text-muted)';
  const label = escapeHtml(`Choose color for ${leaf.subnet.toString()}`);
  return `<button type="button" class="color-bucket" data-node-id="${leaf.id}" data-focus-key="row-color-${leaf.id}" aria-label="${label}" aria-haspopup="true" aria-expanded="false" style="background:${swatchBg}"></button>`;
}

// Render data rows for one tree. Each tree gets its own color cycle
// starting from index 0. Returns the HTML string and the number of
// join columns needed (maxDepth).
export function renderTreeDataRows(treeModel, globalMaxDepth, colOrder, visibleCols, ds) {
  const { entry, leaves, rowColors, vlanValues, joinGrid, consumed } = treeModel;
  const { colorConfig } = ds;
  const isManual = colorConfig && colorConfig.mode === 'manual';

  // Build row HTML
  let html = '';
  let firstVisibleKey = null;
  for (const key of colOrder) {
    if (visibleCols.has(key) && key !== 'join') { firstVisibleKey = key; break; }
  }

  // Track color group index so alternating groups get a CSS marker for
  // colorblind users — subtle left border toggles between groups.
  let prevColor = null;
  let groupIdx = 0;

  leaves.forEach((leaf, rowIdx) => {
    const rowBg = rowColors[rowIdx];
    if (rowBg !== prevColor) { groupIdx++; prevColor = rowBg; }
    // Dark backgrounds need light text for WCAG AA contrast.
    const isDark = hexLuminance(rowBg) < 0.4;
    const classes = [isDark ? 'dark-bg' : '', groupIdx % 2 ? 'group-a' : 'group-b'].filter(Boolean).join(' ');
    const clsAttr = classes ? ` class="${classes}"` : '';
    html += `<tr data-leaf-id="${leaf.id}" tabindex="-1"${clsAttr}>`;

    for (const key of colOrder) {
      if (!visibleCols.has(key)) continue;
      if (key === 'join') {
        // Hidden columns already skipped above; no unreachable placeholder branch.
        html += renderJoinCells(rowIdx, leaf, joinGrid, consumed, globalMaxDepth, rowColors);
        continue;
      }
      const lead = isManual && key === firstVisibleKey ? colorBucketHtml(leaf) : '';
      html += renderCellContent(key, leaf, rowBg, ds, { vlan: vlanValues[rowIdx], lead });
    }

    html += '</tr>';
  });

  return { html, maxDepth: treeModel.maxDepth };
}
