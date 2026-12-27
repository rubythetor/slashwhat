/*! © 2026 slashwhat. MIT License. */
// Inline editing owns its temporary event lifecycle so a row re-render cannot
// swallow the pointer action or strand keyboard focus in a detached input.
import { setInputFeedback } from '../ui/input-feedback.js';

// Delegate reusable click-to-edit behavior so replacement tree bodies inherit
// editing without a post-render wiring pass.
export function attachInlineEdit(
  container, selector, getNode, getProp, field, editClass, placeholder,
  onCommit, onCancel, { idAttr = 'nodeId', onInput = null, validate = null, label = null } = {}
) {
  function beginEdit(span) {
    const nodeId = parseInt(span.dataset[idAttr], 10);
    // Automatic ancestor labels can appear in several leaf rows. Preserve the
    // particular occurrence, including when an earlier blur replaced its DOM.
    const rowId = span.closest?.('tr[data-leaf-id]')?.dataset.leafId;
    const replacement = () => [...container.querySelectorAll(selector)].find(element =>
      element.dataset[idAttr] === String(nodeId)
      && (!rowId || element.closest?.('tr[data-leaf-id]')?.dataset.leafId === rowId));
    // Click's event path can still reference the row replaced by the previous
    // editor's capture handler. Start editing its live counterpart instead.
    if (span.isConnected === false) span = replacement();
    if (!span) return;
    const node = getNode(nodeId);
    if (!node) return;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = editClass;
    if (label) input.setAttribute('aria-label', label);
    input.value = getProp(node);
    if (placeholder) input.placeholder = placeholder;

    let settled = false;
    let pointerPending = false;
    let fallbackTimer = null;

    // The edited span is recreated by either a commit or cancel render.
    const restoreFocus = () => {
      replacement()?.focus();
    };

    // Transient pointer tracking belongs only to this edit, never to later rows.
    const release = () => {
      clearTimeout(fallbackTimer);
      input.removeEventListener('blur', onBlur);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onPointerUp, true);
      document.removeEventListener('click', onPointerClick, true);
      document.removeEventListener('contextmenu', onPointerClick, true);
    };
    // An invalid blur must leave both the committed value and editable draft intact.
    // Enter can cause a render and another blur; settle before notifying the caller.
    const commit = (returnFocus = false) => {
      if (settled) return true;
      if (validate && !setInputFeedback(input, validate(input.value))) return false;
      settled = true;
      release();
      // Undo replaces objects, and deletion can remove this edit's target entirely.
      const live = getNode(nodeId);
      if (!live) { onCancel(nodeId); return true; }
      onCommit(nodeId, { [field]: input.value });
      if (returnFocus) restoreFocus();
      return true;
    };

    // Native pointer focus changes happen before click. Keep the row alive
    // until click capture, when its event path is fixed and delegation survives
    // replacement. Commit before the destination handler sees the edited plan.
    function onPointerDown(event) { pointerPending = event.target !== input; }
    function onPointerClick() { if (pointerPending) commit(); }
    function onBlur() { if (!pointerPending) commit(); }

    // Dragging or cancelled pointer gestures may have no click. After release,
    // settle the edit without waiting indefinitely for a nonexistent event.
    function onPointerUp() {
      if (!pointerPending) return;
      fallbackTimer = setTimeout(() => {
        pointerPending = false;
        if (document.activeElement !== input) commit();
      }, 0);
    }
    input.addEventListener('blur', onBlur);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerUp, true);
    document.addEventListener('click', onPointerClick, true);
    document.addEventListener('contextmenu', onPointerClick, true);
    input.addEventListener('keydown', (event) => {
      if (settled) return;
      // Rejected Enter submissions must retain editing focus so the draft can be corrected.
      if (event.key === 'Enter') { event.preventDefault(); commit(true); }
      // Restore the span before native Tab navigation chooses the next control.
      if (event.key === 'Tab' && !commit(true)) event.preventDefault();
      if (event.key === 'Escape') {
        event.preventDefault();
        settled = true;
        release();
        onCancel(nodeId);
        restoreFocus();
      }
    });
    if (onInput) {
      input.addEventListener('input', () => onInput(input));
      onInput(input);
    }

    span.replaceWith(input);
    input.focus();
    input.select();
  }

  container.addEventListener('click', (event) => {
    const span = event.target.closest(selector);
    if (!span) return;
    event.stopPropagation();
    beginEdit(span);
  });
  container.addEventListener('keydown', (event) => {
    const span = event.target.closest(selector);
    if (!span || !(event.key === 'Enter' || event.key === ' ')) return;
    event.preventDefault();
    beginEdit(span);
  });
}
