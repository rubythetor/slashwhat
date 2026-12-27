/*! © 2026 slashwhat. MIT License. */
// One application instance owns all plan edits, history and revisions for this tab.
import { createMagicLink } from '../core/magic-link.js';
import { createActionController } from './action-controller.js';
import { createUndoManager } from '../core/undo.js';
import { stageForest, getEntries, captureForestIds } from '../core/forest.js';
import { serializeForest } from '../core/config.js';
import { configCapacityError } from '../core/config-limits.js';
import { review, compact } from '../core/review.js';
import { actions, readCommand, runCommand } from './commands.js';
import { readPlan, getSubnets, getOverlaps, help } from './queries.js';

// Budget each intermediate plan too, before another operation can amplify metadata.
function evaluate(commands, initial) {
  let plan = {...initial};
  const results = commands.map((command, index) => {
    try {
      const result = runCommand(command, plan);
      plan = serializeForest(getEntries(), plan.colOrder, plan.visibleCols, plan);
      delete plan.exportedAt;
      const error = configCapacityError(plan);
      if (error) throw Object.assign(Error(error),{code:'CAPACITY'});
      return result;
    } catch (error) {
      throw Object.assign(error, { index });
    }
  });
  return { plan, results };
}

// Retain scoped rendering for actions whose effects stay within one section.
function scope(commands, result) {
  return commands.length === 1 && result.forestId !== undefined
    && !['add', 'remove', 'move'].includes(commands[0].action)
    ? { scope: 'tree', forestId: result.forestId } : { scope: 'full' };
}

// Inject storage, UI and settings adapters so command execution also works headlessly.
export function createApplication({ snapshot, restore, applySettings, files, history = createUndoManager(8), ...adapters }) {
  const listeners = new Set();
  let revision = 0, handoff;
  let busy = false, pending = null, sequence = 0;
  const tab = Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-');
  const discardProposal = () => { pending = null; };
  const getPlan = () => readPlan(snapshot);
  // Presentation changes and loads also notify clients outside the API guard.
  const notify = () => {
    const wasBusy = busy;
    busy = true;
    discardProposal();
    revision++;
    for (const listener of [...listeners]) {
      try { listener({ revision, handoff }); } catch { /* A client cannot veto a committed edit. */ }
    }
    handoff = undefined;
    busy = wasBusy;
  };
  const controller = createActionController({
    snapshot, restore, checkpoint: captureForestIds, pushUndo: history.push, onChange: notify,
    validate: s => configCapacityError(JSON.parse(s)), ...adapters,
  });

  // Callers can recover without parsing thrown messages or reading the DOM.
  function failure(message, code = 'INVALID', index) {
    return { success: false, changed: false, revision, error: { code, message, index } };
  }

  // A stale preview or a nested observer edit must never overwrite another change.
  function guard(options, work, path) {
    if (busy) return failure('Another edit is in progress', 'BUSY');
    busy = true;
    try {
      const expected = options?.expectedRevision;
      if (expected !== undefined && expected !== revision) return failure('Plan changed. Preview again.', 'STALE');
      return work();
    } catch (error) {
      const result = failure(error.message, error.code, error.index);
      result.error.path = error.path ?? path ?? (error.index === undefined ? 'commands' : 'action');
      return result;
    } finally {
      busy = false;
    }
  }

  // Compare drafts with the same names and VLANs visible in Planner.
  function currentReview(plan = getPlan()) {
    return review(getSubnets(plan,true),plan,getOverlaps());
  }

  // Both immediate GUI edits and reviewed drafts publish through exactly one transaction.
  function publish({staged,commands,focus}) {
    const {plan,results} = staged.result;
    return controller.commit({
      atomic:true, request:handoff ? {scope:'full', immediate:true} : scope(commands,results[0]), focus,
      mutate() {
        staged.publish();
        // Restore display choices only for explicit edits, preserving normal layout preferences.
        const {trees, ...settings} = plan;
        applySettings(commands.some(c => c.action === 'setDisplay') ? settings :
          {nameDisplay:plan.nameDisplay, vlanDisplay:plan.vlanDisplay});
        return results[0];
      },
    });
  }

  // An opaque tab-local handle names a private draft. Client data is never read on Apply.
  function apply(id, options) {
    return guard(options, () => {
      if (!pending || pending.id !== id || pending.revision !== revision) return failure('Preview again.', 'STALE');
      const draft = pending;
      discardProposal();
      const {summary,changes,warnings} = draft.report;
      handoff = {summary, ids:changes.flatMap(c => c.after ? [c.after.nodeId] : []),
        warnings:warnings.length, first:warnings[0]?.message};
      let outcome;
      try { outcome = publish(draft); } finally { handoff = undefined; }
      if (outcome.rejected) return failure(outcome.error);
      return {success:true,changed:outcome.changed,revision,operation:'applied',...compact(draft.report)};
    });
  }

  // Validate and copy client input before switching to the detached forest.
  function transact(input, options, preview, multiple, focus) {
    return guard(options, () => {
      const proposing = preview === 'propose';
      if (preview) discardProposal();
      const allowOverlap = options?.allowOverlap === true;
      const items = multiple ? input : [input];
      if (!Array.isArray(items) || !items.length || items.length > 256) throw Error('Use 1–256 commands');
      const commands = Array.from(items, (item,index) => {
        try { return readCommand(item); }
        catch (error) { throw Object.assign(error,{index}); }
      });
      const initial = getPlan();
      const baseline = proposing && currentReview(initial);
      const staged = stageForest(() => {
        const result = evaluate(commands,initial);
        if (proposing) result.report = review(getSubnets(result.plan,true),result.plan,getOverlaps(),baseline,initial);
        return result;
      });
      const {plan,results,report} = staged.result;
      const changed = JSON.stringify(initial) !== JSON.stringify(plan);
      if (proposing) {
        for (const error of report.errors) {
          if (error.code === 'OVERLAP' && allowOverlap) {
            report.warnings.push(error);
            continue;
          }
          const forest = error.proposed?.forestId ?? error.forestId;
          const index = error.proposed
            ? results.findIndex((r,i) => r.forestId === forest && commands[i].action === 'add')
            : results.findLastIndex((r,i) => r.forestId === forest || commands[i].action === 'setGlobalVlan');
          const path = error.proposed ? 'cidr' : 'template';
          return {success:false,changed:false,revision,error:{...error,index,path},...compact(report)};
        }
        report.errors = [];
        const proposalId = changed ? tab + '-' + ++sequence : undefined;
        if (changed) pending = {id:proposalId,revision,commands,staged,report};
        return structuredClone({success:true,changed:false,operation:'preview',wouldChange:changed,revision,
          proposalId,...compact(report)});
      }
      const data = multiple ? { results } : results[0];
      if (preview) return {success:true,changed:false,wouldChange:changed,revision,
        plan:JSON.parse(JSON.stringify(plan)),...data};
      if (changed) {
        const outcome = publish({staged,commands,focus});
        if (outcome.rejected) return failure(outcome.error);
      }
      return {success:true,changed,revision,...data};
    });
  }

  // Replay the original snapshot without recording a new edit.
  function navigate(direction, options) {
    return guard(options, () => {
      const state = history[direction](snapshot());
      if (state) {
        restore(state);
        controller.renderOnly({ scope: 'full' }, { save: true });
        notify();
      }
      return { success: true, changed: Boolean(state), revision };
    });
  }

  // Keep file operations outside command batches. They have irreversible browser
  // effects or require an explicit replacement decision and cannot be previewed.
  function fileAction(method, options, input) {
    return guard(options, () => {
      const before = method === 'loadConfig' && snapshot();
      const outcome = files[method](input);
      const changed = method === 'loadConfig' && before !== snapshot();
      return { success: !outcome.error, changed, revision, ...outcome };
    }, method);
  }

  // Take a consistent snapshot without holding the edit lock across gzip.
  async function createLink(options) {
    const start = guard(options, () => ({plan:getPlan(), revision}));
    if (start.error) return start;
    try {
      const link = await createMagicLink(start.plan, location.origin);
      if (revision !== start.revision) return failure('Plan changed. Share again.', 'STALE');
      return {success:true, changed:false, revision, ...link};
    } catch (error) {
      return failure(error.message, error.code);
    }
  }

  const execute = (command, options) => transact(command, options, false, false);
  const preview = (command, options) => transact(command, options, true, Array.isArray(command));
  const api = Object.freeze({
    get revision() { return revision; },
    ...(files && {
      saveConfig: options => fileAction('saveConfig', options),
      exportCsv: options => fileAction('exportCsv', options),
      loadConfig: (input, options) => fileAction('loadConfig', options, input),
      reset: options => fileAction('reset', options),
    }),
    createLink, help, getPlan, getOverlaps, getSubnets: () => getSubnets(getPlan()),
    execute, preview, validate: preview, contractVersion:3, apply, discardProposal,
    inspect: () => ({success:true, changed:false, revision, ...compact(currentReview(),true)}),
    propose: (command, options) => transact(command, options, 'propose', Array.isArray(command)),
    details: id => pending && id === pending.id
      ? JSON.parse(JSON.stringify({revision,plan:pending.staged.result.plan,...pending.report}))
      : failure('Preview again.', 'STALE'),
    batch: (operations, options) => transact(operations, options, false, true),
    undo: options => navigate('undo', options),
    redo: options => navigate('redo', options),
    subscribe(listener) {
      if (typeof listener !== 'function') throw TypeError('Expected a function');
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ...Object.fromEntries(Object.keys(actions).map(action =>
      [action, (args, options) => execute({ ...args, action }, options)])),
  });
  const dispatch = (command, focus) => transact(command, {}, false, false, focus);
  return { api, controller, dispatch, clearHistory: history.clear };
}
