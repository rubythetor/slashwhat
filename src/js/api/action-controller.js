/*! © 2026 slashwhat. MIT License. */
// action-controller.js — Predictable mutation, history, render, and persistence lifecycle.

// Keep storage writes outside render paths so repeated visual updates cannot
// create duplicate undo states or synchronous localStorage work.
export function createActionController({
  snapshot,
  pushUndo,
  render,
  persist,
  validate = () => null,
  restore,
  checkpoint,
  onRejected = () => {},
  onChange = () => {},
  schedule = setTimeout,
  cancel = clearTimeout,
  persistDelay = 150,
}) {
  let persistTimer = null;
  let generation = 0;

  // Coalesce rapid controls while retaining an explicit flush for page exit.
  function schedulePersist() {
    cancelPendingPersistence();
    const ticket = generation;
    persistTimer = schedule(() => {
      if (ticket !== generation) return;
      persistTimer = null;
      persist();
    }, persistDelay);
  }

  // Capture before mutation and commit effects only when state really changed.
  function commit({ mutate, request = { scope: 'full' }, focus, recordUndo = true, save = true, atomic = false, replacement = false }) {
    const before = snapshot();
    // Restore non-serialized counters as well as the user-visible plan on refusal.
    const rollback = checkpoint?.();
    let result;
    try {
      result = mutate();
      const after = snapshot();
      if (after === before) {
        // Rehydration can reset ID allocators even with byte-identical JSON.
        if (replacement) onChange();
        return { changed: false, result };
      }
      // Rejected edits must not displace the last valid plan or its undo history.
      const error = validate(after);
      if (error) {
        restore(before);
        rollback?.();
        onRejected(error);
        return { changed: false, rejected: true, error, result };
      }
      // Batch actions defer irreversible history/timer effects until rendering and
      // focus succeed, keeping an existing Redo future and pending save intact.
      if (atomic) {
        render(request);
        if (focus) focus(result);
      }
    } catch (error) {
      if (atomic && restore) {
        restore(before);
        rollback?.();
        // A failed partial render needs the restored plan; preserve the original
        // exception even if an unavailable renderer also rejects recovery.
        try { render(request); } catch { /* State/history remain restored. */ }
      }
      throw error;
    }
    if (recordUndo) pushUndo(before);
    if (!atomic) render(request);
    if (save) schedulePersist();
    if (!atomic && focus) focus(result);
    onChange();
    return { changed: true, result };
  }

  // Render restored or initial state without pretending a user mutation occurred.
  function renderOnly(request = { scope: 'full' }, { save = false, focus } = {}) {
    render(request);
    if (save) schedulePersist();
    if (focus) focus();
  }

  // Persist the latest state before navigation so a pending debounce cannot lose work.
  function flush() {
    if (persistTimer === null) return false;
    cancelPendingPersistence();
    persist();
    return true;
  }

  // Invalidate even callbacks already queued when the timer was cancelled.
  function cancelPendingPersistence() {
    generation++;
    const pending = persistTimer !== null;
    if (pending) cancel(persistTimer);
    persistTimer = null;
    return pending;
  }

  return { commit, renderOnly, flush, cancelPendingPersistence, requestPersistence: schedulePersist };
}
