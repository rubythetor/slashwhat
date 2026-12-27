import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createActionController } from '../src/js/api/action-controller.js';

function harness() {
  let state = 0;
  const undo = [];
  const renders = [];
  let saves = 0;
  let nextTimer = 0;
  const timers = new Map();
  const controller = createActionController({
    snapshot: () => String(state),
    pushUndo: value => undo.push(value),
    render: request => renders.push(request),
    persist: () => { saves++; },
    schedule: callback => { const id = ++nextTimer; timers.set(id, callback); return id; },
    cancel: id => timers.delete(id),
  });
  return {
    controller, undo, renders, timers,
    get saves() { return saves; },
    change: value => { state = value; return value; },
    fail: () => { throw new Error('failed'); },
  };
}

describe('createActionController', () => {
  it('rolls back rejected edits before recording history or saving', () => {
    let state = 'valid';
    const effects = [];
    const controller = createActionController({
      snapshot: () => state,
      validate: value => value.length > 10 ? 'Plan too large' : null,
      restore: value => { state = value; },
      onRejected: error => effects.push(error),
      pushUndo: () => effects.push('undo'),
      render: () => effects.push('render'),
      persist: () => effects.push('persist'),
    });
    const result = controller.commit({ mutate: () => { state = 'too large to save'; } });
    assert.equal(result.changed, false);
    assert.equal(result.rejected, true);
    assert.equal(state, 'valid');
    assert.deepEqual(effects, ['Plan too large']);
  });

  it('captures one pre-mutation snapshot and renders the requested scope', () => {
    const h = harness();
    const request = { scope: 'tree', forestId: 7 };
    const result = h.controller.commit({ mutate: () => h.change(1), request });
    assert.equal(result.changed, true);
    assert.equal(result.result, 1);
    assert.deepEqual(h.undo, ['0']);
    assert.deepEqual(h.renders, [request]);
  });

  it('does nothing for a no-op mutation', () => {
    const h = harness();
    const result = h.controller.commit({ mutate: () => h.change(0) });
    assert.equal(result.changed, false);
    assert.deepEqual(h.undo, []);
    assert.deepEqual(h.renders, []);
    assert.equal(h.timers.size, 0);
  });

  it('does not commit effects after a failed mutation', () => {
    const h = harness();
    assert.throws(() => h.controller.commit({ mutate: h.fail }), /failed/);
    assert.deepEqual(h.undo, []);
    assert.deepEqual(h.renders, []);
    assert.equal(h.timers.size, 0);
  });

  it('coalesces persistence and flushes the latest state', () => {
    const h = harness();
    h.controller.commit({ mutate: () => h.change(1) });
    h.controller.commit({ mutate: () => h.change(2) });
    assert.equal(h.timers.size, 1);
    assert.equal(h.controller.flush(), true);
    assert.equal(h.saves, 1);
    assert.equal(h.controller.flush(), false);
  });

  it('can render restored state without history or persistence', () => {
    const h = harness();
    h.controller.renderOnly({ scope: 'full' });
    assert.deepEqual(h.renders, [{ scope: 'full' }]);
    assert.deepEqual(h.undo, []);
    assert.equal(h.timers.size, 0);
  });

  it('runs focus after rendering and passes the mutation result', () => {
    const h = harness();
    const order = [];
    h.renders.push = value => { order.push('render'); return Array.prototype.push.call(h.renders, value); };
    h.controller.commit({
      mutate: () => h.change(3),
      focus: result => order.push(`focus:${result}`),
    });
    assert.deepEqual(order, ['render', 'focus:3']);
  });

  it('supports mutations that should not enter undo history or autosave', () => {
    const h = harness();
    h.controller.commit({ mutate: () => h.change(1), recordUndo: false, save: false });
    assert.deepEqual(h.undo, []);
    assert.equal(h.timers.size, 0);
    assert.equal(h.renders.length, 1);
  });
});

// A callback already queued by the browser must stay invalid after a migration resumes.
it('cancel invalidates pending callbacks and only fresh requests persist', () => {
  const h=harness();h.controller.commit({mutate:()=>h.change(1)});
  const old=[...h.timers.values()][0];
  assert.equal(h.controller.cancelPendingPersistence(),true);
  h.controller.requestPersistence();old();assert.equal(h.saves,0);
  h.controller.flush();assert.equal(h.saves,1);
});
