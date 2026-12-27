import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApplication} from '../src/js/api/application.js';
import {clearForest,getEntries} from '../src/js/core/forest.js';
import {serializeForest} from '../src/js/core/config.js';

test('compact review stays bounded with full detail available at all sizes', () => {
  for (const count of [4,128,1024]) {
    clearForest();
    const {api} = createApplication({snapshot() {
      const plan = serializeForest(getEntries(),[],[],{});
      delete plan.exportedAt;
      return JSON.stringify(plan);
    }, applySettings(){},render(){},schedule(){} });
    const {nodeId} = api.add({cidr:'10.0.0.0/8'});
    const review = api.propose({action:'split',nodeId,prefix:8+Math.log2(count)});
    const details = api.details(review.proposalId);
    assert.equal(details.leaves.length,count);
    assert.equal(review.truncated,count > 8);
    assert.ok(JSON.stringify(review).length < 5000);
    assert.ok(details.changes.length >= count);
  }
});

test('section and settings edits remain visible without returning configuration data', () => {
  clearForest();
  const {api} = createApplication({
    snapshot: () => {
      const plan = serializeForest(getEntries(),[],[],{});
      delete plan.exportedAt;
      return JSON.stringify(plan);
    },
    applySettings(){},render(){},schedule(){},
  });
  const {forestId} = api.add({cidr:'192.0.2.0/24',name:'Lab'});
  const edit = api.propose([{action:'editSection',forestId,name:'Office'},
    {action:'setNaming',mode:'automatic'}]);
  assert.equal(edit.sections[0].oldName,'Lab');
  assert.equal(edit.sections[0].name,'Office');
  assert.deepEqual(edit.settings,['nameDisplay']);
  assert.equal(api.details(edit.proposalId).settings[0].after.value.mode,'automatic');
  const overlap = api.propose([{action:'add',cidr:'192.0.2.0/25'},{action:'setName',nodeId:api.getSubnets()[0].nodeId+1,name:'other'}]);
  assert.equal(overlap.error.index,0);
});

test('review exposes both VLANs when splitting an earlier leaf renumbers a later one', () => {
  clearForest();
  const { api } = createApplication({
    snapshot: () => JSON.stringify(serializeForest(getEntries(), [], [], {})),
    applySettings() {}, render() {}, schedule() {},
  });
  const { forestId, nodeId } = api.add({ cidr: '10.42.0.0/22' });
  api.setVlan({ forestId, template: '{seq 110:10}' });
  const { children } = api.split({ nodeId });
  const preview = api.propose({ action: 'split', nodeId: children[0].id });
  const row = preview.changes.find(change => change.nodeId === children[1].id);
  assert.equal(row.oldVlan, 120);
  assert.equal(row.vlan, 130);
  assert.ok(preview.warnings.some(w => w.code === 'VLAN_CHANGED' && w.nodeId === row.nodeId));
  assert.equal(api.getSubnets()[1].vlan.value, 120);
});

test('display options participate in preview, validation and one atomic publish',()=>{
  clearForest();
  let state={layout:{simpleMode:false,colOrder:['subnet','name','join'],visibleCols:['subnet','join'],
    cellPad:3,rowFontSize:0.875,hdrFontSize:0.975}};
  const {api}=createApplication({
    snapshot() {
      const json=serializeForest(getEntries(),state.layout.colOrder,state.layout.visibleCols,state);
      delete json.exportedAt;
      return JSON.stringify(json);
    },
    applySettings(s){Object.assign(state,s);}, render(){}, schedule(){},
  });
  const before=api.getPlan();
  const display={action:'setDisplay',columns:['name','subnet','join'],colorMode:'alternating',
    altColors:['#123456','#654321'],theme:'Ocean',rangeStyle:'full',usableSeparator:'–',
    ips:'raw',hosts:'si',notesLines:'all',notesSize:'small',cellPad:4,rowFontSize:1,hdrFontSize:1.2};
  const preview=api.propose(display);
  assert.ok(preview.wouldChange,preview.error?.message);
  assert.deepEqual(api.getPlan(),before);
  assert.ok(preview.settings.includes('colorConfig') && preview.settings.includes('layout'));
  const draft=api.details(preview.proposalId).plan;
  assert.equal(draft.rangeDisplay.usable.sep,'–');
  assert.equal(draft.numberDisplay.hosts,'si');
  assert.equal(draft.notesDisplay.lines,'all');
  assert.equal(draft.layout.advanced.cellPad,4);
  assert.deepEqual(draft.visibleCols,display.columns);
  display.altColors[0]='#ffffff';
  api.apply(preview.proposalId);
  assert.deepEqual(api.getPlan(),draft);
  assert.equal(api.getPlan().colorConfig.altColors[0],'#123456');
  for(const bad of [{columns:[]},{columns:['join','name']},{columns:['bogus','join']},
    {columns:['name','name','join']},{columns:'name'},{theme:'unknown'},{cellPad:99},{ips:'%'},
    {altColors:['red','blue']},{notesLines:'50'},{rangeSeparator:'?'},{layout:'other'},
    {layout:'simple',columns:['subnet','join']},{rowFontSize:'1'}]){
    assert.equal(api.setDisplay(bad).success,false,JSON.stringify(bad));
    assert.deepEqual(api.getPlan(),draft);
  }
  assert.ok(api.setDisplay({layout:'simple'}).success);
  assert.equal(api.getPlan().layout.simpleMode,true);
  assert.ok(api.setDisplay({layout:'advanced'}).success);
  assert.deepEqual(api.getPlan(),draft);
});
