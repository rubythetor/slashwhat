import {test} from 'node:test';
import assert from 'node:assert/strict';
import {uiDom} from './helpers/ui-dom.js';
import {initSplitterView} from '../src/js/views/splitter-view.js';

// Use the mounted planner and real codecs. Only stub the OS download and confirm boundaries.
test('AI file operations use the same bytes, validation, history, reset and migration review as Planner', async t => {
  const h = uiDom(t);
  h.element('div', {id:'splitter-table-container'}, document.body);
  const downloads = [];
  h.install('URL', { createObjectURL(blob) { downloads.push(blob); return 'blob:file'; }, revokeObjectURL() {} });
  const api = initSplitterView();
  assert.equal(api.saveConfig().error.code, 'EMPTY');
  assert.equal(api.exportCsv().error.code, 'EMPTY');
  assert.equal(downloads.length, 0);
  const {nodeId} = api.add({cidr:'192.0.2.0/24',name:'Lab'});
  api.editNode({nodeId,label:'=SUM(1,2)',notes:'keep <b>text</b>'});
  const plan = api.getPlan();
  const saved = api.saveConfig();
  assert.ok(saved.success);
  assert.equal(saved.text, await downloads[0].text());
  const config = JSON.parse(saved.text);
  assert.ok(config.exportedAt);
  delete config.exportedAt;
  assert.deepEqual(config, plan);
  const csv = api.exportCsv();
  assert.deepEqual(new Uint8Array(await downloads[1].arrayBuffer()), new TextEncoder().encode(csv.text));
  assert.match(csv.text, /192\.0\.2\.0\/24,"'=SUM\(1,2\)"/);
  assert.equal(csv.changed, false);
  const revision = api.revision;
  for (const invalid of ['{bad', '[]', {}, api.inspect(), { ...plan, version:99 }, ' '.repeat(8388609)]) {
    assert.equal(api.loadConfig(invalid).success, false);
    assert.equal(api.revision, revision);
    assert.deepEqual(api.getPlan(), plan);
  }
  h.install('confirm', () => false);
  assert.equal(api.reset().error.code, 'CANCELLED');
  assert.deepEqual(api.getPlan(), plan);
  h.install('confirm', () => true);
  assert.ok(api.reset().changed);
  assert.equal(api.undo().changed, false);
  assert.equal(api.loadConfig(plan,{expectedRevision:revision}).error.code,'STALE');
  const preview = api.propose({action:'add',cidr:'198.51.100.0/24'});
  assert.equal(api.loadConfig('\uFEFF' + saved.text).changed,true);
  assert.deepEqual(api.getPlan(),plan);
  assert.equal(api.apply(preview.proposalId).error.code,'STALE');
  api.undo();
  assert.equal(api.getSubnets().length,0);
  api.redo();
  assert.deepEqual(api.getPlan(),plan);
  let nested;
  const stop = api.subscribe(() => { nested = api.loadConfig(plan); });
  assert.ok(api.loadConfig(plan).success);
  assert.equal(nested.error.code,'BUSY');
  stop();
  const create = document.createElement;
  document.createElement = tag => tag === 'dialog'
    ? Object.assign(create(tag), { showModal() {}, close() {} }) : create(tag);
  const legacy = {app:'slashwhat',version:2,trees:[{sectionId:'2',vlanTemplate:'{o3}2*3',
    nodes:[{id:99,cidr:'10.0.5.128/26',children:null}]}]};
  const pending = api.loadConfig(legacy);
  assert.equal(pending.pending,'review',JSON.stringify(pending));
  assert.equal(pending.changed,false);
  assert.deepEqual(api.getPlan(),plan);
  const dialog = document.querySelector('dialog');
  assert.ok(dialog);
  dialog.querySelectorAll('button').find(b => b.textContent === 'Cancel').click();
  assert.deepEqual(api.getPlan(),plan);
  assert.equal(document.querySelector('dialog'),null);
});
