/*! © 2026 slashwhat. MIT License. */
// A detached proposal becomes exactly one existing scoped transaction.
import { getNextNodeId } from '../core/splitter.js';
import { canSplitTo, splitToCounts, prepareSplitTo } from '../core/split-to.js';

// Inject fresh state readers so an open menu cannot apply to a loaded or edited plan.
export function createSplitToActions({ getNode, getSnapshot, dispatch, getRevision = () => 0 }) {
  // All options are built synchronously from one plan. Only selection needs
  // another live snapshot, when edits may have occurred since opening the menu.
  function capture(nodeId) {
    if (!canSplitTo(getNode(nodeId))) return null;
    const revision = getSnapshot();
    return { nodeId, version: getRevision(), revision, plan: JSON.parse(revision), nextId: getNextNodeId() };
  }

  // Preview against the shared menu plan. Apply independently revalidates the
  // revision and rebuilds the selected candidate before touching live state.
  function preview(token, target) {
    let leaves;
    try {
      const node = getNode(token?.nodeId);
      leaves = splitToCounts(node, target).leaves;
      prepareSplitTo(node, target, token.plan, token.nextId, token.plan.nameDisplay?.mode === 'automatic');
      return { allowed: true, leaves };
    } catch (error) {
      return { allowed: false, leaves, error: error.message };
    }
  }

  // Reject stale menus even when Undo has restored identical JSON.
  function apply(token, target, focus) {
    if (!token || getSnapshot() !== token.revision || getNextNodeId() !== token.nextId
      || getRevision() !== token.version || !canSplitTo(getNode(token.nodeId))) {
      return { changed: false, rejected: true, error: 'The plan changed. Open Split To again.' };
    }
    const outcome = dispatch({ action: 'split', nodeId: token.nodeId, prefix: target },
      result => focus?.(result.firstChildId));
    if (!outcome.success) return { changed: false, rejected: true, error: outcome.error.message };
    return outcome;
  }

  return { capture, preview, apply };
}
