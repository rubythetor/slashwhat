/*! © 2026 slashwhat. MIT License. */
// CSV formatting stays independent of restore/recovery lifecycle.
import { buildDisplayName } from '../core/naming.js';
import { showToast } from '../ui/toast.js';
import { downloadBlob } from '../ui/download.js';
import { formatCellValue } from './table-render.js';
import { COL_DEF_MAP } from './table-render-constants.js';
import { getLeaves } from '../core/splitter.js';
import { computeTreeVlanValues } from './table-view-model.js';

// --- CSV Export ---

// Excel assumes a legacy code page for CSV unless the file starts with a
// byte-order mark, which turns en-dash range separators and non-ASCII names
// into mojibake. The export exists for spreadsheets, so the file carries one.
const UTF8_BOM = '\uFEFF';

// Prevent CSV injection and field misalignment by quoting values with
// delimiters, quotes, or line breaks. Prefix formula-trigger characters so
// spreadsheet apps don't execute cell values as formulas (OWASP).
// Semicolon and tab are quoted too: spreadsheet locales that use them as the
// list separator would otherwise split the field and expose a formula that
// sits after the split. Leading whitespace is ignored when looking for a
// trigger because some importers trim it before interpreting the cell.
function csvEscape(val) {
  const str = String(val);
  const safe = /^\s*[=+\-@\t\r]/.test(str) ? "'" + str : str;
  if (/[",;\t\r\n]/.test(safe)) {
    return '"' + safe.replace(/"/g, '""') + '"';
  }
  return safe;
}

// Export all visible leaf rows across all trees as a CSV file.
// Uses the currently visible columns (excluding join).
export function buildCsv(entries, leaves, colOrder, visibleCols, ds) {
  const { rangeDisplay, numberDisplay, nameDisplay } = ds;
  const csvCols = colOrder.filter(k => visibleCols.has(k) && k !== 'join');
  const vlanByLeafId = new Map();
  if (csvCols.includes('vlan')) {
    for (const entry of entries) {
      const treeLeaves = getLeaves(entry.tree);
      const values = computeTreeVlanValues(entry, treeLeaves, ds.vlanDisplay, true);
      treeLeaves.forEach((leaf, index) => vlanByLeafId.set(leaf.id, values[index]));
    }
  }
  // Only exported rows can change the consumer's column shape.
  const statuses = csvCols.includes('vlan') && leaves.some(leaf => {
    const v = vlanByLeafId.get(leaf.id);
    return v && (!v.valid || v.warning);
  });
  const headerRow = csvCols.map(k => csvEscape(COL_DEF_MAP[k].label));
  if (statuses) headerRow.push('VLAN Status', 'VLAN Message');
  const rows = [headerRow.join(',')];

  for (const leaf of leaves) {
    const s = leaf.subnet;
    const vals = csvCols.map(key => {
      // Reuse shared formatting for numeric/range columns; only
      // text columns need CSV-specific handling (no HTML markup).
      const shared = formatCellValue(key, s, rangeDisplay, numberDisplay);
      if (shared !== null) return shared;
      switch (key) {
        case 'subnet':   return s.toString();
        case 'name':     return buildDisplayName(leaf, nameDisplay);
        case 'desc':     return leaf.description ?? '';
        case 'notes':    return leaf.notes ?? '';
        case 'vlan': {
          const v = vlanByLeafId.get(leaf.id);
          return (v?.valid && v.value != null) ? String(v.value) : '';
        }
        default:         return '';
      }
    });
    if (statuses) {
      const v = vlanByLeafId.get(leaf.id);
      vals.push(!v ? 'unset' : !v.valid ? 'error' : v.warning ? 'warning' : 'valid', v?.error || '');
    }
    rows.push(vals.map(csvEscape).join(','));
  }

  return rows.join('\n');
}

// Download the exact computed row set without changing table visibility or sequence scope.
export function exportCsv(entries, leaves, colOrder, visibleCols, ds) {
  if (!entries.length) {
    showToast('Nothing to export — add a subnet first', 'warning');
    return { error: { code: 'EMPTY', message: 'Nothing to export' } };
  }
  const csv = buildCsv(entries, leaves, colOrder, visibleCols, ds);
  downloadBlob(new Blob([UTF8_BOM + csv], { type: 'text/csv;charset=utf-8' }), 'slashwhat-export.csv');
  showToast('CSV exported', 'success');
  return { text: UTF8_BOM + csv, filename: 'slashwhat-export.csv' };
}
