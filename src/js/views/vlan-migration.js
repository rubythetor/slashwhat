/*! © 2026 slashwhat. MIT License. */
// vlan-migration.js — Review dialog and recovery panel for changed VLAN results.
// Targeted review makes changed assignments explicit without evaluating imported HTML.
import { downloadBlob } from '../ui/download.js';

let activeDialog;

// Superseding imports close obsolete UI only after the coordinator settles its pause.
export function dismissVlanMigrationReview() {
  if (!activeDialog) return;
  activeDialog.close();
  activeDialog.remove();
  activeDialog = null;
}

// Byte-preserving recovery must download the captured source, never reserialize it.
function downloadOriginal(source) {
  const blob = source instanceof Blob ? source : new Blob([source], { type: 'application/json' });
  downloadBlob(blob, 'slashwhat-original.json');
}

// Native buttons support keyboard activation without bespoke pointer-only controls.
function button(label, action) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', action);
  return element;
}

// Text nodes keep formulas, IDs and messages from imported files out of HTML parsing.
function text(tag, value) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

// Tell the user how many assignments move and what accepting will do, since
// the consequence differs between replacing live work and a startup restore.
function summaryText(count, replacing) {
  const consequence = replacing
    ? 'Accepting replaces your current plan as one undoable action. Save current first if needed.'
    : 'Your saved plan has not been applied. Autosave is paused until you decide.';
  return `${count} assignment${count === 1 ? '' : 's'} change under corrected macro rules. ${consequence}`;
}

// Describe a result as "value (status)", with a dash where no VLAN was produced.
function resultText(result) {
  return `${result.value ?? '—'} (${result.status})`;
}

// Show the formula once when it is unchanged, otherwise the stored text
// (quoted, so stray whitespace is visible) and what it now means.
function formulaText(change) {
  if (change.legacyFormula === change.formula) return change.formula;
  return `${JSON.stringify(change.legacyFormula)} → ${change.formula || '(unset)'}`;
}

// One table row per changed assignment, in the column order of the headings.
function changeRow(change) {
  const row = document.createElement('tr');
  const cells = [
    change.sectionId || String(change.sectionIndex + 1),
    change.subnet,
    formulaText(change),
    resultText(change.old),
    resultText(change.next),
    change.reason,
  ];
  for (const value of cells) row.appendChild(text('td', value));
  return row;
}

// Build the scrollable table of changed rows only; unchanged rows need no review.
function changesTable(changes) {
  const headings = document.createElement('tr');
  for (const label of ['Section', 'Subnet', 'Formula', 'Previously', 'Corrected', 'Reason']) {
    headings.appendChild(text('th', label));
  }
  const head = document.createElement('thead');
  head.appendChild(headings);
  const body = document.createElement('tbody');
  for (const change of changes) body.appendChild(changeRow(change));

  const table = document.createElement('table');
  table.append(head, body);
  const scroll = document.createElement('div');
  scroll.className = 'vlan-migration-rows';
  scroll.appendChild(table);
  return scroll;
}

// Show changed rows only, while explaining that acceptance replaces the current working plan.
export function showVlanMigrationReview({ changes, originalSource, onAccept, onCancel, replacing, saveCurrent }) {
  dismissVlanMigrationReview();
  const priorFocus = document.activeElement;
  const dialog = document.createElement('dialog');
  activeDialog = dialog;
  dialog.className = 'vlan-migration';
  dialog.setAttribute('aria-labelledby', 'vlan-migration-title');
  dialog.setAttribute('aria-describedby', 'vlan-migration-summary');

  const title = text('h2', 'Review changed VLAN calculations');
  title.id = 'vlan-migration-title';
  const summary = text('p', summaryText(changes.length, replacing));
  summary.id = 'vlan-migration-summary';

  let decided = false;
  // Closing first restores keyboard context before acceptance renders replacement rows.
  function finish(action) {
    // A newer import supersedes this review; queued events from its detached
    // buttons must not apply the older plan or clear the new dialog's owner.
    if (decided || activeDialog !== dialog) return;
    decided = true;
    dialog.close();
    dialog.remove();
    activeDialog = null;
    if (priorFocus?.isConnected) priorFocus.focus();
    action();
  }

  const actions = document.createElement('div');
  actions.className = 'vlan-migration-actions';
  const cancel = button('Cancel', () => finish(onCancel));
  actions.append(button('Download original', () => downloadOriginal(originalSource)));
  if (replacing) actions.append(button('Save current', saveCurrent));
  actions.append(cancel, button('Accept corrected plan', () => finish(onAccept)));

  dialog.append(title, summary, changesTable(changes), actions);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    finish(onCancel);
  });
  document.body.appendChild(dialog);
  dialog.showModal();
  // Cancel is the safe default: Enter on a freshly opened review changes nothing.
  cancel.focus();
}

// Keep recovery available across table renders without storing original content in the DOM.
export function showVlanRecovery({ source, review, saveCurrent, otherSources = [] }) {
  clearVlanRecovery();
  const panel = document.createElement('section');
  panel.id = 'vlan-recovery';
  panel.className = 'vlan-recovery';
  panel.setAttribute('aria-label', 'Original plan recovery');
  panel.append(
    text('p', 'Autosave paused. The original is protected; use Save current for manual work before reload.'),
    button('Review original', review),
    button('Download original', () => downloadOriginal(source)),
    button('Save current', saveCurrent),
  );
  // Multiple failed replacements must keep each exact original downloadable until a save succeeds.
  otherSources.forEach((original, index) => {
    panel.appendChild(button(`Download retained original ${index + 2}`, () => downloadOriginal(original)));
  });
  const main = document.querySelector('main') || document.body;
  main.appendChild(panel);
}

// Only confirmed persistence allows the retained-source controls to disappear.
export function clearVlanRecovery() {
  document.getElementById('vlan-recovery')?.remove();
}
