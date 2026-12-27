/*! © 2026 slashwhat. MIT License. */
// event-wiring.js — Installs durable delegated handlers once for the splitter UI.

import { attachSplitToHandlers } from './split-to-menu.js';
import { getEntries, findNodeAcrossForest } from '../core/forest.js';
import { findNodeById } from '../core/splitter.js';
import { COLUMN_DEFS } from './table-render-constants.js';
import {
  attachDivideHandlers, attachJoinHandlers, attachNameEditHandlers,
  attachSeparatorEditHandlers, attachDescriptionEditHandlers,
  attachNotesEditHandlers, attachTreeHeaderHandlers, attachInputRowHandlers,
} from './table-events.js';
import {
  attachHeaderNameEditHandlers, attachHeaderDescEditHandlers,
  attachHeaderNotesEditHandlers, attachHeaderSectionIdEditHandlers,
  attachHeaderVlanEditHandlers,
} from './header-edit.js';
import { attachColumnControls, resetColumnLayout } from './column-controls.js';
import {
  showRangeStyleMenu, showNumberFormatMenu, showNotesFormatMenu,
  showNameFormatMenu, showNameConvertMenu,
} from './header-menus.js';
import { showToast } from '../ui/toast.js';
import { showVlanMenu } from './vlan-menu.js';
import {
  attachFontSizeHandlers, attachPaddingHandlers, attachColorControlHandlers,
  attachBucketHandlers, showManualColorPicker,
} from './color-controls.js';

const initializedContainers = new WeakSet();

// Resolve ownership at action time because tree bodies and loaded forests change.
function forestIdForNode(nodeId) {
  return getEntries().find(entry => findNodeById(entry.tree, nodeId))?.id ?? null;
}

// Detect whether automatic naming needs a conversion choice before switching modes.
function hasAnyLabels() {
  const check = node => (node.label ?? '') !== ''
    || Boolean(node.children && (check(node.children[0]) || check(node.children[1])));
  return getEntries().some(entry => check(entry.tree));
}

// Menu and inline edits can exceed capacity before the controller renders anything.
function report(outcome) {
  if (!outcome.success) showToast(outcome.error.message, 'warning', 5000);
  return outcome;
}

// Open settings menus with callbacks that resolve fresh state when the user commits.
function showColumnSettings(th, col, getContext) {
  const ctx = getContext();
  if (col === 'range' || col === 'usable') {
    showRangeStyleMenu(th, col, ctx.rangeDisplay[col], updated => {
      getContext().commitFull(() => { getContext().rangeDisplay[col] = updated; });
    });
    return;
  }
  if (col === 'ips' || col === 'hosts') {
    showNumberFormatMenu(th, col, ctx.numberDisplay[col], format => {
      getContext().commitFull(() => { getContext().numberDisplay[col] = format; });
    });
    return;
  }
  if (col === 'notes') {
    showNotesFormatMenu(th, ctx.notesDisplay, updated => {
      getContext().commitFull(() => getContext().setNotesDisplay(updated));
    });
    return;
  }
  if (col === 'name') {
    const labelsExist = hasAnyLabels();
    const needsConversion = ctx.nameDisplay.mode === 'manual' && labelsExist;
    const automatic = conversion => report(getContext().api.setNaming({ mode: 'automatic', conversion }));
    showNameFormatMenu(th, ctx.nameDisplay, updated => report(getContext().api.setNaming(updated)),
      needsConversion ? anchor => showNameConvertMenu(anchor,
        () => automatic('convert'), () => automatic('clear'), () => {}
      ) : undefined);
    return;
  }
  if (col === 'vlan') {
    showVlanMenu(th, ctx.vlanDisplay,
      updated => report(getContext().api.setGlobalVlan({ ...updated, clearOverrides: true })),
      updated => report(getContext().api.setGlobalVlan(updated))
    );
  }
}

// Install all durable handlers once; getContext prevents stale captured state.
export function initEventHandlers(tableContainer, getContext) {
  if (initializedContainers.has(tableContainer)) return;
  initializedContainers.add(tableContainer);
  const getNode = id => findNodeAcrossForest(id);
  const getEntry = id => getEntries().find(entry => entry.id === id);
  // Inline editors replace their display span before committing, so a no-op
  // still needs a scoped render to restore the non-editing presentation.
  const commit = (forestId, command, focus) => {
    const outcome = report(getContext().dispatch(command, focus));
    if (!outcome.changed) getContext().renderTree(forestId);
    return outcome;
  };
  const commitTree = (forestId, patch) => commit(forestId, { action: 'editSection', forestId, ...patch });
  const commitNode = (nodeId, patch, focus) => {
    const forestId = forestIdForNode(nodeId);
    if (forestId !== null) return commit(forestId, { action: 'editNode', nodeId, ...patch }, focus);
  };
  const cancelNode = nodeId => {
    const forestId = forestIdForNode(nodeId);
    if (forestId !== null) getContext().renderTree(forestId);
  };
  const cancelTree = forestId => getContext().renderTree(forestId);

  attachDivideHandlers(tableContainer, getNode, commitNode);
  attachSplitToHandlers(tableContainer, { getNode, dispatch: getContext().dispatch, getRevision: () => getContext().api.revision,
    getSnapshot: () => getContext().getSnapshot(),
  });
  attachJoinHandlers(tableContainer, getNode, commitNode);
  attachNameEditHandlers(tableContainer, getNode, commitNode, cancelNode);
  attachSeparatorEditHandlers(tableContainer, getNode, commitNode, cancelNode);
  attachDescriptionEditHandlers(tableContainer, getNode, commitNode, cancelNode);
  attachNotesEditHandlers(tableContainer, getNode, commitNode, cancelNode);
  attachInputRowHandlers(tableContainer, (...args) => getContext().onSubnetSubmit(...args));

  attachHeaderSectionIdEditHandlers(tableContainer, getEntry, commitTree, cancelTree);
  attachHeaderNameEditHandlers(tableContainer, getEntry, commitTree, cancelTree);
  attachHeaderDescEditHandlers(tableContainer, getEntry, commitTree, cancelTree);
  attachHeaderNotesEditHandlers(tableContainer, getEntry, commitTree, cancelTree);
  attachHeaderVlanEditHandlers(
    tableContainer, getEntry, () => getContext().vlanDisplay.template, commitTree, cancelTree
  );

  attachTreeHeaderHandlers(tableContainer, {
    onCollapse: forestId => getContext().api.toggleCollapse({ forestId }),
    onDelete: forestId => {
      if (!confirm('Delete this section and all its subnets?')) return;
      getContext().api.remove({ forestId });
    },
    onMoveUp: forestId => getContext().api.move({ forestId, direction: -1 }),
    onMoveDown: forestId => getContext().api.move({ forestId, direction: 1 }),
  });

  attachColumnControls(tableContainer,
    () => ({ colOrder: getContext().colOrder, visibleCols: getContext().visibleCols }),
    mutate => getContext().commitFull(mutate), {
      onSettingsClick: (th, col) => showColumnSettings(th, col, getContext),
      onResetLayout: () => getContext().commitFull(() => {
        const current = getContext();
        resetColumnLayout(current.colOrder, current.visibleCols, COLUMN_DEFS);
      }),
    });

  attachFontSizeHandlers(tableContainer, '.hdr-font',
    () => ({ size: getContext().hdrFontSize, opts: getContext().HDR_FONT_OPTS }),
    mutate => getContext().commitFull(mutate));
  attachFontSizeHandlers(tableContainer, '.row-font',
    () => ({ size: getContext().rowFontSize, opts: getContext().ROW_FONT_OPTS }),
    mutate => getContext().commitFull(mutate));
  attachPaddingHandlers(tableContainer,
    () => ({ padding: getContext().cellPad, opts: getContext().PAD_OPTS }),
    mutate => getContext().commitFull(mutate));

  tableContainer.addEventListener('click', event => {
    if (event.target.closest('.tooltip-toggle-label')) {
      getContext().commitFull(() => getContext().setShowTooltips(!getContext().showTooltips));
    } else if (event.target.closest('.warnings-toggle-label')) {
      getContext().commitFull(() => getContext().setShowWarnings(!getContext().showWarnings));
    }
  });
  attachColorControlHandlers(tableContainer, () => getContext().colorConfig,
    updated => getContext().commitFull(() => getContext().setColorConfig(updated)));
  attachBucketHandlers(tableContainer, (bucket, nodeId) => {
    const node = getNode(parseInt(nodeId, 10));
    if (!node) return;
    // Inline/Notes dismissal can replace the row during this click's capture phase.
    const anchor = tableContainer.querySelector(`.color-bucket[data-node-id="${nodeId}"]`) || bucket;
    showManualColorPicker(anchor, nodeId, getContext().colorConfig, node.color || null,
      (id, color) => {
        commitNode(parseInt(id, 10), { color });
        // Scoped and no-op commits replace the row; return to its new trigger after both.
        tableContainer.querySelector(`.color-bucket[data-node-id="${id}"]`)?.focus();
      });
  });
}
