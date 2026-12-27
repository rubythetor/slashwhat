import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../src/js/api/application.js';
import { clearForest, getEntries, replaceForest } from '../src/js/core/forest.js';
import { getNextNodeId, setNextNodeId } from '../src/js/core/splitter.js';
import { serializeForest, deserializeConfig } from '../src/js/core/config.js';

function setup() {
  clearForest();
  let settings = deserializeConfig(serializeForest([], [], [], {}));
  setNextNodeId(0);
  const events = [];
  const { api, controller } = createApplication({
    snapshot() {
      const plan = serializeForest(getEntries(), [], [], settings);
      delete plan.exportedAt;
      return JSON.stringify(plan);
    },
    restore(s) {
      settings = deserializeConfig(JSON.parse(s));
      replaceForest(settings.entries);
    },
    applySettings: state => { Object.assign(settings, state); },
    render: () => events.push('render'), schedule: () => events.push('save'),
  });
  return { api, events, controller };
}

const add = { action: 'add', cidr: '192.0.2.0/24' };
test('preview and rejected batches leave both allocators, history and effects alone', () => {
  const { api, events } = setup();
  const commands = [add, { action: 'split', nodeId: 0, prefix: 26 }];
  const preview = api.preview(commands);
  assert.equal(preview.plan.trees[0].nodes.length, 7);
  assert.equal(api.batch([...commands, { action: 'split', nodeId: 0 }]).error.index, 2);
  assert.equal(api.undo().changed, false);
  assert.equal(api.revision, 0);
  assert.equal(getNextNodeId(), 0);
  assert.deepEqual(events, []);
  const changes = [];
  api.subscribe(() => { throw Error('observer'); });
  const stop = api.subscribe(change => changes.push(change.revision));
  assert.equal(api.batch(commands, { expectedRevision: 0 }).success, true);
  assert.deepEqual(api.getPlan(), preview.plan);
  assert.equal(api.getSubnets().length, 4);
  assert.deepEqual(events, ['render', 'save']);
  api.undo();
  assert.equal(api.getPlan().trees.length, 0);
  assert.equal(api.execute(add, { expectedRevision: 0 }).error.code, 'STALE');
  stop();
  api.redo();
  assert.deepEqual(changes, [1, 2]);
  assert.deepEqual(api.getPlan(), preview.plan);
});

test('explicit conflict resolution, settings, capacity and detached reads', () => {
  const { api } = setup();
  assert.ok(Object.isFrozen(api));
  const { nodeId, forestId } = api.add({ cidr: '2001:db8::/48' });
  assert.equal(api.setVlan({ forestId, template: '105' }).changed, true);
  assert.equal(api.setName({ nodeId, name: ' web ' }).changed, true);
  assert.equal(api.validate({ action: 'split', nodeId, prefix: 64 }).success, false);
  const { children } = api.split({ nodeId });
  assert.equal(children.length, 2);
  const rows = api.getSubnets();
  assert.equal(rows[0].label, 'web 1');
  assert.equal(rows[0].vlan.value, 105);
  assert.equal(typeof rows[0].usableHosts, 'string');
  rows[0].label = 'mutated';
  api.getPlan().trees.length = 0;
  assert.equal(api.getSubnets()[0].label, 'web 1');
  assert.equal(api.join({ nodeId }).error.code, 'CONFLICT');
  assert.equal(api.join({ nodeId, label: 'web' }).changed, true);
  api.add({ cidr: '2001:db8::/48' });
  assert.deepEqual(api.getOverlaps().sort(), [0, 1]);
  assert.equal(api.move({ forestId: 1, direction: -1 }).changed, false);
  assert.ok(api.help().actions.split);
});

test('malformed commands never reach the live model', () => {
  const { api } = setup();
  api.execute(add);
  for (const cmd of [null, {}, { action:'constructor' }, { ...add, sectionId:'a' },
    { action:'editNode', nodeId:0, color:'xxx' }, { action:'editNode', nodeId:0, notes:{} },
    { action:'setVlan', forestId:0, template:'{bad}' }, { action:'remove', forestId:45 },
    { action:'split', nodeId:0, bogus:true }, { action:'join', nodeId:0 }]) {
    assert.equal(api.execute(cmd).success, false, JSON.stringify(cmd));
  }
  assert.equal(api.revision, 1);
});

test('metadata, collapse and ordering survive batch undo and redo on duplicate roots', () => {
  const { api } = setup();
  const first = api.execute(add);
  const second = api.execute(add);
  const before = api.getPlan();
  const edits = [
    { action: 'editSection', forestId: first.forestId, name: 'Lab', sectionId: '01', notes: 'note' },
    { action: 'setGlobalVlan', template: '110', clearOverrides: true },
    { action: 'toggleCollapse', forestId: first.forestId },
    { action: 'move', forestId: first.forestId, direction: -1 },
    { action: 'editNode', nodeId: first.nodeId, label: 'Lab', color: '#fedcba' },
    { action: 'setNaming', mode: 'automatic' },
    { action: 'split', nodeId: first.nodeId },
  ];
  assert.equal(api.batch(edits).success, true);
  const after = api.getPlan();
  assert.equal(after.trees[0].collapsed, true);
  assert.equal(after.trees[0].sectionId, '01');
  assert.equal(after.trees[0].nodes[1].color, '#fedcba');
  assert.equal(after.trees[1].forestId, second.forestId);
  assert.deepEqual(after.trees[1], before.trees[0]);
  assert.equal(api.getSubnets()[0].vlan.value, 110);
  api.undo();
  assert.deepEqual(api.getPlan(), before);
  api.redo();
  assert.deepEqual(api.getPlan(), after);
  assert.equal(api.execute({ ...add, 'name?': 'typo' }).success, false);
});

test('subscribers cannot start a nested edit during a GUI-only transaction', () => {
  const { api, controller } = setup();
  api.execute(add);
  let nested;
  api.subscribe(() => { nested = api.execute(add); });
  controller.commit({ mutate() { getEntries()[0].name = 'from UI'; } });
  assert.equal(nested.error?.code, 'BUSY');
  assert.equal(api.getPlan().trees.length, 1);
  assert.equal(api.revision, 2);
});

test('rejection after a GUI transaction preserves pending preview IDs', () => {
  const { api, controller } = setup();
  api.execute(add);
  const temporary = api.execute(add);
  api.remove({ forestId: temporary.forestId });
  const before = api.preview(add);
  const result = controller.commit({ mutate() { getEntries()[0].notes = 'x'.repeat(8388608); } });
  assert.equal(result.rejected, true);
  assert.deepEqual(api.preview(add), before);
});

test('review blocks new leaf overlaps and invalid VLANs while permitting remediation', () => {
  const {api} = setup();
  api.batch([add,{action:'split',nodeId:0}]);
  const duplicate = {action:'add',cidr:'192.0.2.32/27'};
  const blocked = api.propose(duplicate);
  assert.equal(blocked.error.code,'OVERLAP');
  assert.equal(blocked.error.existing.cidr,'192.0.2.0/25');
  assert.equal(blocked.error.existing.nodeId,1);
  assert.equal(blocked.proposalId,undefined);
  const allowed = api.propose(duplicate,{allowOverlap:true});
  assert.equal(allowed.warnings[0].relationship,'contained-by');
  assert.ok(api.apply(allowed.proposalId).changed);
  const edit = api.propose({action:'setName',nodeId:1,name:'Staff'});
  assert.ok(edit.success);
  assert.ok(edit.warnings.length);
  const bad = api.propose({action:'setGlobalVlan',template:'4095'});
  assert.equal(bad.error.code,'INVALID_VLAN');
  assert.equal(api.apply(edit.proposalId).error.code,'STALE');
  const last = api.propose({action:'remove',forestId:1});
  api.undo();
  assert.equal(api.apply(last.proposalId).error.code,'STALE');
});

test('Planner rejects automatic allocation and tracking inputs without committing a partial batch', () => {
  const {api, events} = setup();
  const allocate = {action:'allocate', parent:{cidr:'198.51.100.0/24'}, networks:[{ref:'staff',hosts:42}]};
  for (const run of [api.propose, api.preview, api.validate, api.execute]) {
    assert.equal(run(allocate).success, false);
  }
  for (const cmd of [allocate, {action:'editNode',ref:'staff',label:'Staff'},
    ...['hosts','growthPercent','gatewayAddressesPerNetwork','status','headroom','ref','reservations']
      .map(key => ({action:'editNode',nodeId:0,[key]:1}))]) {
    for (const run of [api.propose,api.batch]) {
      assert.equal(run([add,cmd]).error.index,1);
    }
  }
  assert.equal(api.allocate,undefined);
  assert.equal(api.inventory,undefined);
  assert.equal(api.revision,0);
  assert.equal(getNextNodeId(),0);
  assert.deepEqual(events,[]);
});

test('reviewed splits keep exact address counts without inferred usage and undo as one edit', () => {
  const {api} = setup();
  const commands = [add,{action:'split',nodeId:0},{action:'editNode',nodeId:1,label:'Staff',notes:'Office'}];
  const first = api.propose(commands);
  const next = api.propose(commands);
  assert.equal(api.apply(first.proposalId).error.code,'STALE');
  const details = api.details(next.proposalId);
  assert.equal(details.plan.version,3);
  assert.equal(details.leaves[0].notes,'Office');
  details.plan.trees.length = 0;
  assert.ok(api.apply(next.proposalId).changed);
  assert.equal(api.apply(next.proposalId).error.code,'STALE');
  const plan = api.getPlan();
  assert.equal(plan.trees.length,1);
  const state = api.inspect();
  assert.deepEqual(state.leaves.map(r => r.usableHosts),['126','126']);
  for (const {plan: config, ...data} of [state,next,details]) {
    assert.doesNotMatch(JSON.stringify(data), /"(status|ref|hosts|required|headroom|occupied|reserved|available|unknown|freeBlocks|largestFree|freeRanges)":/);
  }
  api.undo();
  assert.equal(api.inspect().summary.leaves,0);
  api.redo();
  assert.deepEqual(api.getPlan(),plan);
});

test('row-only metadata cannot change a hidden parent through a batch', () => {
  const {api} = setup();
  const {nodeId} = api.execute(add);
  api.split({nodeId});
  for (const patch of [{color:'#123456'},{notes:'hidden'},{description:'hidden'}]) {
    assert.equal(api.propose({action:'editNode',nodeId,...patch}).success,false);
  }
});

test('hierarchical edits target only name segments and separators shown by Planner', () => {
  const {api} = setup();
  const {nodeId} = api.execute(add);
  api.split({nodeId});
  assert.equal(api.setName({nodeId,name:'Hidden'}).success,false);
  assert.equal(api.editNode({nodeId:1,separator:'/'}).success,false);
  api.undo();
  api.setNaming({mode:'automatic'});
  api.setName({nodeId,name:'Site'});
  const {firstChildId} = api.split({nodeId});
  assert.ok(api.setName({nodeId,name:'HQ'}).changed);
  assert.equal(api.editNode({nodeId,separator:'/'}).success,false);
  assert.ok(api.editNode({nodeId:firstChildId,separator:'/'}).changed);
  assert.equal(api.getSubnets()[0].name,'HQ/1');
  api.setName({nodeId,name:''});
  assert.equal(api.editNode({nodeId,label:'Invisible'}).success,false);
});

test('published cumulative previews match the guide, commit once and undo together', () => {
  const { api } = setup();
  const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  const guide = read('ai-instructions/index.html');
  const example = id => JSON.parse(guide.split('<code id="' + id + '">')[1].split('</code>')[0]);
  // The console omits undefined fields during JSON serialization.
  const displayed = value => JSON.parse(JSON.stringify(value));
  const { previews } = JSON.parse(read('ai/examples.json')).progressivePreview;
  const before = api.getPlan();
  let review, draft;
  assert.equal(previews.length, 3);
  for (const [i, commands] of previews.entries()) {
    assert.deepEqual(example('batch-' + (i + 1)), commands);
    if (i) assert.deepEqual(commands.slice(0, previews[i-1].length), previews[i-1]);
    review = api.propose(commands, { expectedRevision: 0 });
    draft = api.details(review.proposalId);
    assert.deepEqual(api.getPlan(), before);
    assert.equal(getNextNodeId(), 0);
    if (!i) {
      assert.equal(draft.sections[0].name, 'Office');
      assert.equal(draft.leaves[0].name, '');
    }
  }
  assert.deepEqual(displayed({...review, proposalId:'example-id'}), example('preview-result'));
  assert.deepEqual(draft.leaves[0], example('leaf-result'));
  const applied = api.apply(review.proposalId, {expectedRevision: 0});
  assert.deepEqual(displayed(applied), example('apply-result'));
  assert.deepEqual(api.getPlan(), draft.plan);
  const identity = ({forestId,nodeId,cidr,name,vlan}) => ({forestId,nodeId,cidr,name,vlan});
  assert.deepEqual(api.getSubnets().map(identity), draft.leaves.map(identity));
  const stale = api.propose(previews[2], {expectedRevision: 0});
  assert.deepEqual(displayed(stale), example('stale-result'));
  api.undo();
  assert.deepEqual(api.getPlan(), before);
});

test('IDs from earlier previews work with an existing section and survive Apply', () => {
  const {api} = setup();
  api.execute({action:'add',cidr:'198.51.100.0/24'});
  const before = api.getPlan();
  const commands = [add];
  const preview = () => api.propose(commands, {expectedRevision:1});
  const first = preview();
  const {forestId,nodeId} = first.changes[0];
  assert.ok(forestId > 0 && nodeId > 0);
  commands.push({action:'setVlan',forestId,template:'{seq 100:1}'},{action:'split',nodeId,prefix:26});
  const second = preview();
  for (const leaf of second.changes) commands.push({action:'setName',nodeId:leaf.nodeId,name:leaf.cidr});
  const last = preview();
  assert.deepEqual(last.changes, second.changes.map(row => ({...row,name:row.cidr})));
  assert.deepEqual(api.getPlan(), before);
  const draft = api.details(last.proposalId);
  assert.equal(api.apply(last.proposalId).changed,true);
  assert.deepEqual(api.getPlan(),draft.plan);
  api.undo();
  assert.deepEqual(api.getPlan(),before);
});
