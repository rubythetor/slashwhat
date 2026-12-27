/*! © 2026 slashwhat. MIT License. */
// table-events.js — One-time delegated interaction handling for splitter rows.

import { joinChoices, validateSectionId } from '../api/commands.js';
import { parseSubnetInput } from '../core/parse.js';
import { Subnet } from '../core/subnet.js';
import { showToast } from '../ui/toast.js';
import { showMergeConflict } from './merge-conflict.js';
import { showNotesPopup } from './notes-popup.js';
import { applySubnetValidation, applyDigitValidation, applyLengthValidation } from './input-validation.js';
import { setInputFeedback } from '../ui/input-feedback.js';
import { attachInlineEdit } from './inline-edit.js';

// Restore context after scoped replacement so keyboard and screen-reader users
// land on the row created by their split or join action.
function focusLeafRow(container, nodeId) {
  const row = container.querySelector(`tr[data-leaf-id="${nodeId}"]`);
  if (row) row.focus({ preventScroll: false });
}

// Elements with role="button" must answer the same keys a native button does.
function isActivationKey(event) {
  return event.key === 'Enter' || event.key === ' ';
}

// Delegate divide actions so new leaf links work immediately after tree-only rendering.
export function attachDivideHandlers(container, getNode, onCommit) {
  container.addEventListener('click', (event) => {
    const link = event.target.closest('.splitter-divide-link');
    if (!link) return;
    event.preventDefault();
    const node = getNode(parseInt(link.dataset.nodeId, 10));
    if (!node) return;
    onCommit(node.id, { action: 'split' }, result => focusLeafRow(container, result.firstChildId));
  });
}

// A dialog's choices are valid only for the exact sibling metadata it displayed.
// Compare values rather than identity so a lossless Undo reconstruction stays valid.
function mergeRevision(node) {
  const fields = item => [item.id, item.subnet.toString(), item.label ?? '',
    item.description ?? '', item.notes ?? '', item.color ?? null, Boolean(item.children)];
  return JSON.stringify([fields(node), ...(node.children || []).map(fields)]);
}

// Preserve conflict resolution while making join cells durable delegated targets.
export function attachJoinHandlers(container, getNode, onCommit) {
  function activate(cell) {
    const node = getNode(parseInt(cell.dataset.nodeId, 10));
    if (!node || !node.children) return;
    const revision = mergeRevision(node);
    const [left, right] = node.children;
    const ld = left.description ?? '', rd = right.description ?? '';
    const ln = left.notes ?? '', rn = right.notes ?? '';
    const { names, conflicts } = joinChoices(node);
    const choices = conflicts.includes('label') ? names.map(({ index, value }) =>
      ({ label: index ? String(index) : 'Parent', value })) : [];
    const defaultName = names[0]?.value || '';

    const doMerge = (description, notes, name = defaultName) => {
      try {
        const live = getNode(node.id);
        if (!live?.children || mergeRevision(live) !== revision) {
          throw new Error('That subnet changed — try the join again');
        }
        onCommit(node.id, { action: 'join', description, notes, label: name },
          result => focusLeafRow(container, result.nodeId));
      } catch (error) {
        showToast(error.message, 'error');
      }
    };
    if (!conflicts.length) doMerge(ld, ln);
    else showMergeConflict(ld, rd, ln, rn, doMerge, choices);
  }

  container.addEventListener('click', (event) => {
    const cell = event.target.closest('.splitter-join-cell.mergeable');
    if (cell) activate(cell);
  });
  container.addEventListener('keydown', (event) => {
    const cell = event.target.closest('.splitter-join-cell.mergeable');
    if (!cell || !isActivationKey(event)) return;
    event.preventDefault();
    activate(cell);
  });
}

// Click-to-edit for a name segment. Names are trimmed because surrounding
// spaces are invisible in the table yet would break prefix matching.
export function attachNameEditHandlers(container, getNode, onCommit, onCancel) {
  attachInlineEdit(container, '.name-segment', getNode,
    node => node.label, 'label',
    'name-edit', 'name', onCommit, onCancel);
}

// Click-to-edit for the separator before a name segment. An emptied
// separator reverts to "-" so path segments can never fuse together.
export function attachSeparatorEditHandlers(container, getNode, onCommit, onCancel) {
  attachInlineEdit(container, '.name-separator', getNode,
    node => node.separator, 'separator',
    'name-edit name-sep-edit', '', onCommit, onCancel);
}

// Click-to-edit for a row's description, stored exactly as typed.
export function attachDescriptionEditHandlers(container, getNode, onCommit, onCancel) {
  attachInlineEdit(container, '.desc-text', getNode,
    node => node.description ?? '', 'description',
    'name-edit desc-edit', 'description', onCommit, onCancel);
}

// Notes use a popup, but delegation keeps newly rendered previews interactive.
export function attachNotesEditHandlers(container, getNode, onCommit, onCancel) {
  function activate(span) {
    const nodeId = parseInt(span.dataset.nodeId, 10);
    const node = getNode(nodeId);
    if (!node) return;
    // An edit committed during click capture may already have replaced the row.
    const anchor = container.querySelector(`.notes-preview[data-node-id="${nodeId}"]`) || span;
    showNotesPopup(anchor, node.notes ?? '',
      value => onCommit(nodeId, { notes: value }),
      () => onCancel(nodeId));
  }
  container.addEventListener('click', (event) => {
    const span = event.target.closest('.notes-preview');
    if (!span) return;
    event.stopPropagation();
    activate(span);
  });
  container.addEventListener('keydown', (event) => {
    const span = event.target.closest('.notes-preview');
    if (!span || !isActivationKey(event)) return;
    event.preventDefault();
    activate(span);
  });
}

// Tree controls stay valid across full renders because their action metadata is stable.
export function attachTreeHeaderHandlers(container, callbacks) {
  container.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action][data-forest-id]');
    if (!button) return;
    event.stopPropagation();
    const forestId = parseInt(button.dataset.forestId, 10);
    const callback = {
      collapse: callbacks.onCollapse,
      delete: callbacks.onDelete,
      'move-up': callbacks.onMoveUp,
      'move-down': callbacks.onMoveDown,
    }[button.dataset.action];
    if (callback) callback(forestId);
  });
}

// Delegate validation and Enter submission so the input body can survive tree renders.
export function attachInputRowHandlers(container, onSubmit) {
  container.addEventListener('input', (event) => {
    const input = event.target;
    if (input.classList.contains('forest-input')) applySubnetValidation(input);
    else if (input.classList.contains('forest-input-sid')) {
      applyDigitValidation(input);
      setInputFeedback(input, validateSectionId(input.value));
    } else if (input.classList.contains('forest-input-name')) applyLengthValidation(input, 30);
  });

  container.addEventListener('keydown', (event) => {
    const input = event.target;
    if (event.key !== 'Enter' || !input.closest('.forest-input-row')) return;
    if (!input.matches('.forest-input, .forest-input-sid, .forest-input-name')) return;
    event.preventDefault();
    const row = input.closest('.forest-input-row');
    const subnetInput = row.querySelector('.forest-input');
    const sidInput = row.querySelector('.forest-input-sid');
    const nameInput = row.querySelector('.forest-input-name');
    // Column visibility can remove the subnet field while leaving metadata inputs.
    if (!subnetInput) {
      showToast('Show the Subnet column to add a subnet', 'info');
      return;
    }
    const raw = subnetInput.value.trim();
    applySubnetValidation(subnetInput, true);
    // Enter in any field must preserve the entire draft when the ID needs correction.
    const sectionId = sidInput?.value ?? '';
    if (sidInput && !setInputFeedback(sidInput, validateSectionId(sectionId))) {
      sidInput.focus();
      return;
    }
    if (!raw) return;
    try {
      const { addr, prefix } = parseSubnetInput(raw);
      const subnet = new Subnet(addr, prefix);
      const name = nameInput ? nameInput.value.trim() : '';
      if (onSubmit(subnet, sectionId, name) === false) return;
      // A successful commit may replace the input row; rejected additions keep
      // the original text so users can revise it without retyping their work.
      for (const selector of ['.forest-input', '.forest-input-sid', '.forest-input-name']) {
        const field = container.querySelector(selector);
        if (!field) continue;
        field.value = '';
        field.classList.remove('input-valid', 'input-invalid');
        if (selector === '.forest-input') setInputFeedback(field);
      }
    } catch { /* The associated validation message keeps the failed draft correctable. */ }
  });
}
