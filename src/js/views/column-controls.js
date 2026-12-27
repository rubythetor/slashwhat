/*! © 2026 slashwhat. MIT License. */
// column-controls.js — Hover-revealed column controls.
// Wires click handlers for reorder arrows, hide/restore buttons, and
// the "settings" label that opens format menus. Replaces the old
// drag-and-drop system with simple click-based interactions.

// Reorder visible columns without affecting hidden ones. Mutates colOrder by reference.
function swapColumn(col, direction, colOrder, visibleCols) {
  const visCols = colOrder.filter(k => visibleCols.has(k) && k !== 'join');
  const visIdx = visCols.indexOf(col);
  const isLeft = direction === 'left';

  if (isLeft && visIdx <= 0) return false;
  if (!isLeft && visIdx >= visCols.length - 1) return false;

  const swapWith = isLeft ? visCols[visIdx - 1] : visCols[visIdx + 1];
  const aIdx = colOrder.indexOf(col);
  const bIdx = colOrder.indexOf(swapWith);
  [colOrder[aIdx], colOrder[bIdx]] = [colOrder[bIdx], colOrder[aIdx]];
  return true;
}

// Reset restores only which columns show and in what order. It must not
// touch Simple/Advanced mode, padding or fonts: the button promises "default
// column layout", and silently switching mode hid the very controls in use.
// Mutates both collections in place because delegated handlers hold them.
export function resetColumnLayout(colOrder, visibleCols, columnDefs) {
  colOrder.splice(0, colOrder.length, ...columnDefs.map(column => column.key));
  visibleCols.clear();
  columnDefs.filter(column => column.defaultOn).forEach(column => visibleCols.add(column.key));
}

// The join column is structural, and a table with no columns cannot render
// a section header at all — a loaded file can omit join, so the "at least
// one column stays" floor has to be enforced here rather than assumed.
export function canHideColumn(col, visibleCols) {
  if (!col || col === 'join') return false;
  return visibleCols.has(col) && visibleCols.size > 1;
}

// Install one delegated column listener so replacement headers inherit controls.
// getState resolves current arrays because load/restore may replace their objects.
export function attachColumnControls(container, getState, onChange, menuCallbacks) {
  container.addEventListener('click', (event) => {
    const thead = event.target.closest('thead');
    if (!thead) return;
    const { colOrder, visibleCols } = getState();

    const arrow = event.target.closest('.col-arrow');
    if (arrow) {
      event.stopPropagation();
      const direction = arrow.classList.contains('col-arrow-left') ? 'left' : 'right';
      onChange(() => swapColumn(arrow.dataset.col, direction, colOrder, visibleCols));
      return;
    }

    const hide = event.target.closest('.col-hide-btn');
    if (hide) {
      event.stopPropagation();
      const col = hide.dataset.col;
      if (canHideColumn(col, visibleCols)) onChange(() => visibleCols.delete(col));
      return;
    }

    const restore = event.target.closest('.col-restore-btn');
    if (restore) {
      event.stopPropagation();
      const col = restore.dataset.col;
      if (!col) return;
      const rect = restore.getBoundingClientRect();
      const center = rect.left + rect.width / 2;
      const headers = [...thead.querySelectorAll('.col-labels-row th[data-col]')];
      const before = headers.find(th => {
        const thRect = th.getBoundingClientRect();
        return thRect.left + thRect.width / 2 >= center;
      })?.dataset.col || null;
      onChange(() => {
        const current = colOrder.indexOf(col);
        if (current !== -1) colOrder.splice(current, 1);
        const target = before ? colOrder.indexOf(before) : colOrder.indexOf('join');
        colOrder.splice(target < 0 ? colOrder.length : target, 0, col);
        visibleCols.add(col);
      });
      return;
    }

    if (event.target.closest('.col-reset-btn')) {
      event.stopPropagation();
      if (confirm('Reset columns to default layout?')) menuCallbacks?.onResetLayout?.();
      return;
    }

    const settings = event.target.closest('.col-settings-label');
    if (settings) {
      event.stopPropagation();
      const th = settings.closest('th');
      menuCallbacks?.onSettingsClick?.(th, th.dataset.col);
    }
  });
}
