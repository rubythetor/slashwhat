import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConfigRestorer } from '../src/js/views/config-restoration.js';
import { createAutosaveSession } from '../src/js/views/autosave-state.js';

// Observe real session guards while replacing only the side-effect/UI boundary.
function harness() {
 let storage='original',revision='working',applied=0,review,recovery,pending=true,writes=0,fail=false;
 const session=createAutosaveSession({readCurrent:()=>storage});
 const events=[];
 const restorer=createConfigRestorer({snapshot:()=>revision,session,
  controller:{cancelPendingPersistence(){const old=pending;pending=false;events.push('cancel');return old;},requestPersistence(){pending=true;}},
  apply(json,startup){assert.ok(Object.isFrozen(json));applied++;revision='accepted';events.push(startup?'startup':'undoable');},
  persist(){writes++; if(fail)return false; return session.persist(()=>{storage='corrected';return {written:true,raw:storage,saved:true};});},
  showReview:value=>{review=value;},showRecovery:value=>{recovery=value;},clearRecovery:()=>{recovery=null;},saveCurrent(){},notice:value=>events.push(value)});
 return {restorer,session,events,get review(){return review;},get recovery(){return recovery;},get applied(){return applied;},get writes(){return writes;},get storage(){return storage;},get pending(){return pending;},edit(){revision='edited';},otherTab(){storage='newer';},fail(){fail=true;}};
}
function fixture(template='{o3}2*3') {return {app:'slashwhat',version:2,trees:[{sectionId:'2',vlanTemplate:template,nodes:[{id:99,cidr:'10.0.5.128/26',children:null}]}]};}

test('manual review cancel preserves working plan and resumes only its old pending save',()=>{
 const h=harness(), source=new Blob(['\ufeff {original}\r\n']);h.restorer.begin()(fixture(),source);
 assert.equal(h.applied,0);assert.equal(h.session.persist(()=>true),false);
 assert.equal(h.review.originalSource,source);h.review.onCancel();
 assert.equal(h.applied,0);assert.equal(h.writes,0);assert.equal(h.storage,'original');assert.equal(h.pending,true);
 assert.equal(h.review.onAccept(),false);
});
test('startup cancellation retains exact source; later review replaces manual work once',async()=>{
 const h=harness(),raw='\ufeff  original\r\n';h.restorer.begin(true)(fixture(),new Blob([raw]));h.review.onCancel();
 assert.ok(h.recovery);assert.equal(await h.recovery.source.text(),'  original\r\n'); // Blob.text strips UTF-8 BOM; byte identity is checked below.
 assert.deepEqual([...new Uint8Array(await h.recovery.source.arrayBuffer())],[...new TextEncoder().encode(raw)]);
 h.edit();assert.equal(h.session.persist(()=>true),false);
 h.recovery.review();assert.equal(h.review.replacing,true);assert.equal(h.review.onAccept(),true);
 assert.equal(h.applied,1);assert.ok(h.events.includes('undoable'));assert.equal(h.storage,'corrected');assert.equal(h.recovery,null);
});
test('storage changes, working edits and newer imports invalidate reviewed acceptance',()=>{
 for(const change of ['otherTab','edit']){const h=harness();h.restorer.begin()(fixture(),'raw');h[change]();assert.equal(h.review.onAccept(),false);assert.equal(h.applied,0);assert.ok(h.recovery);assert.equal(h.session.persist(()=>true),false);}
 const h=harness();h.restorer.begin()(fixture(),'first');const old=h.review;h.restorer.begin()(fixture(),'second');assert.equal(old.onAccept(),false);assert.equal(old.onCancel(),false);assert.equal(h.review.onAccept(),true);assert.equal(h.applied,1);
});
test('unchanged legacy files bypass review; persistence failures retain original recovery',()=>{
 const unchanged=harness();unchanged.restorer.begin(true)(fixture('105'),'raw');assert.equal(unchanged.review,undefined);assert.equal(unchanged.applied,1);assert.ok(unchanged.events.includes('startup'));
 const failed=harness();failed.fail();failed.restorer.begin()(fixture(),'original bytes');assert.equal(failed.review.onAccept(),false);assert.equal(failed.applied,1);assert.equal(failed.storage,'original');assert.ok(failed.recovery);assert.equal(failed.session.persist(()=>true),false);
});
test('new readers invalidate callbacks even before the new file has loaded',()=>{
 const h=harness();const first=h.restorer.begin();const second=h.restorer.begin();assert.equal(first(fixture(),'late'),false);second(fixture(),'current');assert.equal(h.review.originalSource,'current');
});

// Replacing a pending review with a modern import must not strand invisible paused autosave.
test('superseding review with unchanged plan or abandoned reader resumes safely',()=>{
 for(const replacement of [true,false]) {
  const h=harness();h.restorer.begin()(fixture(),'first');const old=h.review;
  const next=h.restorer.begin();
  if(replacement) next(fixture('105'),'modern');
  assert.equal(old.onAccept(),false);
  assert.equal(h.session.persist(()=>true),true);
  assert.equal(h.applied,replacement?1:0);
 }
});

// Repeated storage/hash failures must not discard a prior retained original on a new import.
test('retains earlier originals through replacement failures until confirmed persistence',()=>{
 const h=harness();h.fail();h.restorer.begin(true)(fixture(),'original A');h.review.onAccept();
 assert.equal(h.recovery.source,'original A');
 const second=fixture('105');second.version=3;second.vlanMacroVersion=2;
 h.restorer.begin()(second,'original B');
 assert.equal(h.recovery.source,'original A');
 assert.deepEqual(h.recovery.otherSources,['original B']);
 assert.equal(h.applied,2);assert.equal(h.session.persist(()=>true),false);
});

// A transaction's capacity rejection is not successful acceptance, even if the old plan can save.
test('rejected application preserves original and never persists or claims success',()=>{
 let review,recovery,writes=0;const messages=[];
 const session=createAutosaveSession({readCurrent:()=> 'baseline'});
 const restorer=createConfigRestorer({snapshot:()=> 'old',session,
  controller:{cancelPendingPersistence:()=>false,requestPersistence(){}},
  apply:()=>({changed:false,rejected:true,error:'Plan exceeds 8 MiB'}),persist:()=>{writes++;return true;},
  showReview:v=>review=v,showRecovery:v=>recovery=v,clearRecovery(){},saveCurrent(){},notice:v=>messages.push(v)});
 restorer.begin()(fixture(),'exact source');assert.equal(review.onAccept(),false);assert.equal(writes,0);assert.equal(recovery.source,'exact source');
 assert.ok(messages.every(message=>!message.includes('Plan restored')));assert.match(messages[0],/8 MiB/);
 restorer.begin(true)(fixture('105'),'second source');assert.equal(writes,0);
});

// A requested load of an unchanged plan is confirmed; a startup restore is silent.
test('direct restores confirm manual loads only', () => {
  const session = createAutosaveSession({ readCurrent: () => 'stored' });
  const events = [];
  const restorer = createConfigRestorer({
    snapshot: () => 'working',
    session,
    controller: { cancelPendingPersistence() { return false; }, requestPersistence() {} },
    apply: (json, startup) => { events.push(startup ? 'startup' : 'manual'); },
    persist: () => true,
    showReview() {}, showRecovery() {}, clearRecovery() {}, saveCurrent() {}, notice() {},
    onLoaded: () => events.push('confirmed'),
  });
  const plan = { app: 'slashwhat', version: 3, vlanMacroVersion: 2,
    trees: [{ nodes: [{ id: 0, cidr: '10.0.0.0/24', children: null }] }] };
  assert.equal(restorer.begin(true)(plan, 'raw'), true);
  assert.equal(restorer.begin()(plan, 'raw'), true);
  assert.deepEqual(events, ['startup', 'manual', 'confirmed']);
});

test('a late file or example cannot overwrite work edited after starting the read', () => {
  const h = harness();
  const receive = h.restorer.begin();
  h.edit();
  assert.equal(receive(fixture('105'), 'late'), false);
  assert.equal(h.applied, 0);
  assert.equal(h.pending, true);
  assert.ok(h.events.some(message => /changed/i.test(message)));
});
