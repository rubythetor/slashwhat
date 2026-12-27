/*! © 2026 slashwhat. MIT License. */
// undo.js — Pure undo/redo stack manager.
// Stores opaque snapshots (strings) with a configurable depth cap
// and a memory byte-size cap to prevent unbounded growth.
// No DOM, no imports — fully testable in isolation.

// Default memory cap: 5MB keeps a long session's history from consuming
// excessive RAM. Typical plans are tens of kilobytes, so all levels fit;
// a plan near the 8 MiB save budget deliberately keeps only its most recent
// snapshot rather than holding hundreds of megabytes of history.
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

// Estimate memory footprint of a snapshot string (2 bytes per char in JS).
function sizeOf(s) { return typeof s === 'string' ? s.length * 2 : 0; }

// Factory for an undo manager that caps history at maxLevels entries
// AND maxBytes total memory across both stacks. The caller is responsible
// for creating and applying snapshots; this module only manages the two
// stacks and the push/pop lifecycle.
export function createUndoManager(maxLevels = 8, maxBytes = DEFAULT_MAX_BYTES) {
  let stack = [];
  let redoStack = [];
  let totalBytes = 0;

  // Keep the immediate reverse action even for one oversized plan. Discard
  // distant history first so trimming never skips a state within a retained path.
  function trimMemory(retained = stack, opposite = redoStack) {
    while (totalBytes > maxBytes && retained.length + opposite.length > 1) {
      const oldest = opposite.length ? opposite : retained;
      totalBytes -= sizeOf(oldest.shift());
    }
  }

  return {
    // Record a new state. Clears the redo future (standard UX: a new
    // action after undo discards the forward history).
    push(snapshot) {
      totalBytes += sizeOf(snapshot);
      stack.push(snapshot);
      if (stack.length > maxLevels) totalBytes -= sizeOf(stack.shift());
      // Clear redo stack and reclaim its memory.
      for (const s of redoStack) totalBytes -= sizeOf(s);
      redoStack.length = 0;
      trimMemory();
    },

    // Move one step backward. Caller passes the current state so it
    // can be saved to the redo stack. Enforce the shared budget here too:
    // this current plan can be much larger than its recorded predecessor.
    undo(currentSnapshot) {
      if (stack.length === 0) return null;
      totalBytes += sizeOf(currentSnapshot);
      redoStack.push(currentSnapshot);
      const popped = stack.pop();
      totalBytes -= sizeOf(popped);
      trimMemory(redoStack, stack);
      return popped;
    },

    // Move one step forward. Caller passes the current state so it
    // can be saved to the undo stack without letting history exceed its budget.
    redo(currentSnapshot) {
      if (redoStack.length === 0) return null;
      totalBytes += sizeOf(currentSnapshot);
      stack.push(currentSnapshot);
      const popped = redoStack.pop();
      totalBytes -= sizeOf(popped);
      trimMemory();
      return popped;
    },

    // Let the UI enable or disable its undo/redo controls without peeking
    // at the stacks themselves.
    canUndo() { return stack.length > 0; },
    canRedo() { return redoStack.length > 0; },

    // Expose the accounting so tests can prove the cap never drifts.
    totalBytes() { return totalBytes; },

    // Discard all history (e.g. on full reset).
    clear() {
      stack = [];
      redoStack = [];
      totalBytes = 0;
    },
  };
}
