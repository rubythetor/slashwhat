import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRenderScope } from '../src/js/views/render-scope.js';

function model(depth, ids = [1]) {
  return { globalMaxDepth: depth, treeById: new Map(ids.map(id => [id, {}])) };
}

describe('resolveRenderScope', () => {
  it('keeps a valid tree request scoped when geometry is stable', () => {
    assert.equal(resolveRenderScope(
      { scope: 'tree', forestId: 1 }, model(3), model(3), true
    ), 'tree');
  });

  it('uses full rendering for global requests or missing previous state', () => {
    assert.equal(resolveRenderScope({ scope: 'full' }, model(2), model(2), true), 'full');
    assert.equal(resolveRenderScope({ scope: 'tree', forestId: 1 }, null, model(2), true), 'full');
  });

  it('escalates when global join depth changes', () => {
    assert.equal(resolveRenderScope(
      { scope: 'tree', forestId: 1 }, model(2), model(3), true
    ), 'full');
  });

  it('escalates for a stale id or missing tree body', () => {
    assert.equal(resolveRenderScope(
      { scope: 'tree', forestId: 9 }, model(2), model(2), true
    ), 'full');
    assert.equal(resolveRenderScope(
      { scope: 'tree', forestId: 1 }, model(2), model(2), false
    ), 'full');
  });
});
