/*! © 2026 slashwhat. MIT License. */
// notes-popup.js — Reusable notes editing popup.
// Creates a fixed-positioned popup with a textarea and save/cancel buttons.
// Extracted from table-events.js because it's a cross-cutting UI component
// shared by both node-level and header-level notes editing.
import { positionPopup } from '../ui/popup-position.js';
let closeActive = null;

// Shared notes popup: creates a fixed popup with textarea and save/cancel.
// Handles click-outside dismiss and Escape key. Returns the popup element
// so tests can drive it; production callers rely on the callbacks alone.
export function showNotesPopup(anchorEl, currentValue, onSave, onCancel) {
  // Prevent duplicate popups
  closeActive?.();

  const popup = document.createElement('div');
  popup.className = 'notes-popup';
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', 'Edit notes');
  popup.style.position = 'fixed';
  let releasePosition = null;
  let closed = false;

  const textarea = document.createElement('textarea');
  textarea.className = 'notes-textarea';
  textarea.value = currentValue;
  textarea.placeholder = 'Add notes\u2026';
  textarea.setAttribute('aria-label', 'Notes text');

  // Restore context and remove all listeners, including when another editor replaces this one.
  const close = () => {
    if (closed) return;
    closed = true;
    // Outside clicks may have already focused another field; retain that destination.
    const returnFocus = popup.contains(document.activeElement);
    popup.remove();
    releasePosition?.();
    document.removeEventListener('click', outsideClick, true);
    popup.removeEventListener('keydown', onKeydown);
    closeActive = null;
    if (returnFocus && anchorEl.isConnected) anchorEl.focus();
  };
  // Every way out (save, cancel, Escape, outside press, replacement) goes
  // through here so the caller hears exactly one outcome per popup, even if
  // a queued event arrives after it has already closed.
  const settle = (outcome) => {
    if (closed) return;
    close();
    outcome();
  };
  closeActive = () => settle(onCancel);

  function onKeydown(ke) {
    if (ke.key === 'Escape') settle(onCancel);
  }
  popup.addEventListener('keydown', onKeydown);

  const btnRow = document.createElement('div');
  btnRow.className = 'notes-btn-row';

  const saveBtn = document.createElement('button');
  saveBtn.className = 'notes-save-btn';
  saveBtn.textContent = '\u2713';
  saveBtn.title = 'Save';
  saveBtn.setAttribute('aria-label', 'Save notes');
  saveBtn.addEventListener('click', () => settle(() => onSave(textarea.value)));

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'notes-cancel-btn';
  cancelBtn.textContent = '\u2717';
  cancelBtn.title = 'Cancel';
  cancelBtn.setAttribute('aria-label', 'Cancel editing');
  cancelBtn.addEventListener('click', () => settle(onCancel));

  btnRow.appendChild(saveBtn);
  btnRow.appendChild(cancelBtn);
  popup.appendChild(textarea);
  popup.appendChild(btnRow);
  document.body.appendChild(popup);
  releasePosition = positionPopup(popup, anchorEl);
  textarea.focus();

  // Wait until click capture fixes the destination event path. Cancelling on
  // mousedown re-renders the row early and swallows its pending Divide/edit click.
  function outsideClick(e) {
    if (!popup.contains(e.target)) settle(onCancel);
  }
  requestAnimationFrame(() => { if (!closed) document.addEventListener('click', outsideClick, true); });

  return popup;
}
