/*! © 2026 slashwhat. MIT License. */
// header-edit.js — Edit handlers for forest entry-level description/notes.
// These are independent from node-level properties, so the tree header row
// has its own values even when the tree is unsplit (root === leaf).

import { attachInlineEdit } from './inline-edit.js';
import { showNotesPopup } from './notes-popup.js';
import { computeVlan, validateVlanTemplate, normalizeVlanTemplate } from '../core/vlan-macro.js';
import { setInputFeedback } from '../ui/input-feedback.js';
import { validateSectionId } from '../api/commands.js';
import { Subnet } from '../core/subnet.js';

// Click-to-edit for the header row's description cell.
// Delegates to attachInlineEdit with forestId lookup instead of nodeId.
export function attachHeaderDescEditHandlers(container, getEntry, onCommit, onCancel) {
  attachInlineEdit(
    container, '.header-desc-text', getEntry,
    (entry) => entry.description ?? '',
    'description',
    'name-edit desc-edit', 'description', onCommit, onCancel,
    { idAttr: 'forestId' }
  );
}

// Click-to-edit for the header row's section name cell.
export function attachHeaderNameEditHandlers(container, getEntry, onCommit, onCancel) {
  attachInlineEdit(
    container, '.header-name-text', getEntry,
    (entry) => entry.name ?? '',
    'name',
    'name-edit desc-edit', 'name', onCommit, onCancel,
    { idAttr: 'forestId' }
  );
}

// Click-to-edit for the header row's section ID (numeric only).
// Preserve invalid drafts because removing characters could assign a different VLAN.
export function attachHeaderSectionIdEditHandlers(container, getEntry, onCommit, onCancel) {
  attachInlineEdit(
    container, '.header-sid-text', getEntry,
    (entry) => entry.sectionId ?? '',
    'sectionId',
    'name-edit sid-edit', '#', onCommit, onCancel,
    { idAttr: 'forestId', label: 'Section ID', validate: validateSectionId,
      onInput: input => setInputFeedback(input, validateSectionId(input.value)) }
  );
}

// Click-to-edit for the header row's VLAN template cell.
// Show the inherited template as a hint so blur cannot turn it into an override.
// Input text turns red when the macro produces an invalid VLAN.
export function attachHeaderVlanEditHandlers(container, getEntry, getGlobalTemplate, onCommit, onCancel) {
  const sample = Subnet.parse('10.1.50.0/24');
  attachInlineEdit(
    container, '.header-vlan-text', getEntry,
    (entry) => normalizeVlanTemplate(entry.vlanTemplate),
    'vlanTemplate',
    'name-edit vlan-edit', '{o3}', onCommit, onCancel,
    { idAttr: 'forestId', validate: validateVlanTemplate, label: 'Section VLAN template', onInput: (input) => {
      input.placeholder = normalizeVlanTemplate(getGlobalTemplate()) || '{o3}';
      setInputFeedback(input, validateVlanTemplate(input.value));
      const result = input.value ? computeVlan(input.value, sample, '5', 0) : null;
      input.classList.toggle('vlan-macro-valid', Boolean(result?.valid));
      input.classList.toggle('vlan-macro-invalid', Boolean(result && !result.valid));
    }}
  );
}

// Click-to-open popup for the header row's notes cell.
// Keeps its own pattern (popup, not inline input) since it's fundamentally
// different from the click-to-edit flow.
export function attachHeaderNotesEditHandlers(container, getEntry, onCommit, onCancel) {
  function activate(span) {
    const forestId = parseInt(span.dataset.forestId, 10);
    const entry = getEntry(forestId);
    if (!entry) return;
    // A preceding inline edit may replace the header before this click bubbles.
    const anchor = container.querySelector(`.header-notes-text[data-forest-id="${forestId}"]`) || span;
    showNotesPopup(anchor, entry.notes ?? '',
      value => onCommit(forestId, { notes: value }),
      () => onCancel(forestId));
  }
  container.addEventListener('click', (event) => {
    const span = event.target.closest('.header-notes-text');
    if (!span) return;
    event.stopPropagation();
    activate(span);
  });
  container.addEventListener('keydown', (event) => {
    const span = event.target.closest('.header-notes-text');
    if (!span || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    activate(span);
  });
}
