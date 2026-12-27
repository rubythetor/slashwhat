/*! © 2026 slashwhat. MIT License. */
// render-scope.js — Pure safety decision for full versus per-tree rendering.

// Escalate whenever global table geometry or the target body is uncertain;
// scoped rendering is an optimization and must never become a correctness risk.
export function resolveRenderScope(request, previousModel, nextModel, hasTreeBody) {
  if (!request || request.scope !== 'tree') return 'full';
  if (!previousModel || previousModel.globalMaxDepth !== nextModel.globalMaxDepth) return 'full';
  if (!nextModel.treeById.has(request.forestId) || !hasTreeBody) return 'full';
  return 'tree';
}
