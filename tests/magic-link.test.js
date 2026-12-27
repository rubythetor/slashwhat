import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync, gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {createApplication} from '../src/js/api/application.js';
import {clearForest,getEntries} from '../src/js/core/forest.js';
import {serializeForest} from '../src/js/core/config.js';
import {setNextNodeId} from '../src/js/core/splitter.js';
import {createLayoutState} from '../src/js/views/layout-state.js';
import {createMagicLink, readMagicLink} from '../src/js/core/magic-link.js';

const origin = 'https://example.org';
const unpack = url => JSON.parse(gunzipSync(Buffer.from(url.split('#p1=')[1],'base64url')));
const fragment = data => '#p1=' + gzipSync(JSON.stringify(data)).toString('base64url');

function planner() {
  clearForest();
  setNextNodeId(0);
  const layout = createLayoutState();
  const range = {style:'short',sep:' to '};
  const settings = {layout:layout.snapshot(),rangeDisplay:{range,usable:range},numberDisplay:{ips:'locale',hosts:'locale'}};
  return createApplication({
    snapshot() {
      const plan = serializeForest(getEntries(),layout.colOrder,layout.visibleCols,settings);
      delete plan.exportedAt;
      return JSON.stringify(plan);
    },
    applySettings(s) {Object.assign(settings,s);},render(){},schedule(){},
  }).api;
}

test('p1 preserves dual-stack plans, overrides, explicit child IDs and Unicode without modifying the source',async()=>{
  const api = planner();
  const {previews} = JSON.parse(readFileSync('src/ai/examples.json')).progressivePreview;
  api.batch(previews[2]);
  const {nodeId,forestId} = api.add({cidr:'2001:db8::/63',name:'München ☁'});
  api.split({nodeId});
  api.toggleCollapse({forestId});
  api.editNode({nodeId:3,notes:'<b>☎</b>',description:'東京',color:'#123456'});
  const plan = api.getPlan();
  assert.equal(plan.trees.length,2);
  const result = await createMagicLink(plan,origin);
  assert.match(result.url,/^https:\/\/example.org\/#p1=[\w-]+$/);
  assert.equal(result.warning,undefined);
  const raw = unpack(result.url);
  assert.deepEqual(raw.settings,{});
  assert.deepEqual(await readMagicLink(new URL(result.url).hash),plan);
  assert.deepEqual(api.getPlan(),plan);
  plan.layout.cellPad=0;
  plan.colorConfig.theme='Moody';
  plan.visibleCols=['subnet'];
  plan.layout.simpleMode=true;
  plan.layout.advanced.rowFontSize=1;
  plan.trees[0].nodes[0].separator='';
  const custom = await createMagicLink(plan,origin);
  assert.deepEqual(unpack(custom.url).settings.colorConfig,{theme:'Moody'});
  assert.deepEqual(await readMagicLink(new URL(custom.url).hash),plan);
});

test('share refuses empty, stale, oversized and unsupported requests and warns about long links',async t=>{
  const api=planner();
  const old=Object.getOwnPropertyDescriptor(globalThis,'location');
  Object.defineProperty(globalThis,'location',{value:{origin},configurable:true});
  t.after(()=>{if(old)Object.defineProperty(globalThis,'location',old);else delete globalThis.location;});
  assert.equal((await api.createLink()).error.code,'EMPTY');
  api.add({cidr:'10.0.0.0/16'});
  assert.equal((await api.createLink({expectedRevision:0})).error.code,'STALE');
  const pending=api.createLink();
  api.split({nodeId:0,prefix:25});
  assert.equal((await pending).error.code,'STALE');
  const link=await api.createLink();
  assert.ok(link.warning && link.url.length>2000 && link.url.length<=8000);
  const plan=api.getPlan();
  plan.trees[0].nodes[0].notes=Array.from({length:5000},(_,i)=>String(i*i)).join(',');
  await assert.rejects(createMagicLink(plan,origin),{code:'CAPACITY'});
  const gzip=globalThis.CompressionStream;
  try {
    globalThis.CompressionStream=undefined;
    assert.equal((await api.createLink()).error.code,'UNSUPPORTED');
  } finally { globalThis.CompressionStream=gzip; }
});

test('untrusted links reject corrupt bytes, excessive expansion and malformed plans',async()=>{
  const api=planner();
  api.add({cidr:'192.0.2.0/24'});
  api.split({nodeId:0});
  const {url}=await createMagicLink(api.getPlan(),origin);
  for(const bad of ['#p2=abc','#p1=','#p1=abc!','#p1=AAAA','#p1='+'A'.repeat(8001),
    '#p1='+gzipSync(' '.repeat(2_000_000)).toString('base64url'),fragment({trees:[]})]){
    await assert.rejects(readMagicLink(bad));
  }
  for(const change of [
    p=>p.settings.unknown=1, p=>p.settings.layout={advanced:42},
    p=>p.trees[0].ids[0][1]=0, p=>p.trees[0].ips[0][1]=256,
    p=>p.trees[0].prefix[0]=33,p=>p.trees[0].prefix.length=0,
    p=>p.trees[0].left[0][0]=99,p=>p.trees[0].text={notes:[true]},
    p=>p.trees[0].branches[0]=3,p=>p.trees[0].ips.pop(),
  ]){
    const data=unpack(url);
    change(data);
    await assert.rejects(readMagicLink(fragment(data)));
  }
});

test('sharing UI handles clipboard refusal, cancellation, review and invalid input without auto-loading',async t=>{
  const {uiDom}=await import('./helpers/ui-dom.js');
  const {initPlanLinks}=await import('../src/js/views/plan-links.js');
  const h=uiDom(t);
  const el=id=>h.element('button',{id},document.body);
  const dialog=Object.assign(el('plan-link'),{showModal(){this.open=true;},close(){this.open=false;}});
  const share=el('share-btn'),action=el('link-action'),message=el('link-message'),url=el('share-url');
  const close=el('link-dismiss');
  el('link-title');el('link-detail');
  const api=planner();
  let load,copy;
  const client={createLink:()=>api.createLink(), revision:4,
    loadConfig(plan,options){load={plan,options};return {success:true};}};
  h.install('history',{replaceState(){location.hash='';}});
  location.hash='#about';
  initPlanLinks(client);
  assert.ok(!dialog.open);
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  async function ready() {
    for(let i=0;i<1000 && !dialog.open;i++)await tick();
    assert.equal(dialog.open,true);
  }
  share.click();
  await ready();
  assert.match(message.textContent,/Add a subnet/);
  close.click();
  api.add({cidr:'198.51.100.0/24'});
  share.click();
  await ready();
  assert.ok(url.value.includes('#p1='));
  const link=url.value;
  url.select=()=>{copy='selected';};
  await action.onclick();
  assert.equal(copy,'selected');
  const prop=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText(v){copy=v;}}}});
  t.after(()=>{if(prop)Object.defineProperty(globalThis,'navigator',prop);else delete globalThis.navigator;});
  await action.onclick();
  assert.equal(copy,link);
  close.click();
  assert.equal(url.value,'');
  location.hash='#p2=abc';
  h.fire('hashchange',window);
  await ready();
  assert.match(message.textContent,/Invalid/);
  location.hash=link.slice(link.indexOf('#'));
  h.fire('hashchange',window);
  await ready();
  assert.equal(load,undefined);
  action.onclick();
  assert.deepEqual(load,{plan:api.getPlan(),options:{expectedRevision:4}});
  assert.ok(!dialog.open);
});

test('the published display command and both layouts survive a magic link exactly',async()=>{
  const api=planner();
  api.add({cidr:'203.0.113.0/24'});
  const guide=readFileSync('src/ai-instructions/index.html','utf8');
  const cmd=JSON.parse(guide.split('<code id="display-example">')[1].split('</code>')[0]);
  for(const command of [cmd,{action:'setDisplay',layout:'simple'},{action:'setDisplay',layout:'advanced'}]){
    const proposal=api.propose(command);
    const {plan}=api.details(proposal.proposalId);
    assert.equal(api.apply(proposal.proposalId).changed,true);
    assert.equal(plan.colorConfig.theme,'Ocean');
    assert.deepEqual(plan.layout.advanced.visibleCols,cmd.columns);
    const {url}=await createMagicLink(plan,origin);
    assert.deepEqual(await readMagicLink(new URL(url).hash),plan);
  }
});

test('original p1 defaults remain readable even when future editor settings change',async()=>{
  // Independent fixture holds every address byte and both child references.
  const hash=fragment({settings:{},trees:[{
    forestId:5,rootCIDR:'192.0.2.0/24',metadata:{},text:{label:['','Staff','Guests']},
    ids:[[0,1,2],[1,1,1]],branches:[1,0,0],left:[[1],[1]],right:[[2],[1]],
    ips:[[0,0,128],[2,2,2],[0,0,0],[192,192,192]],prefix:[24,25,25],
  }]});
  const plan=await readMagicLink(hash);
  assert.equal(plan.version,3);
  assert.equal(plan.colorConfig.theme,'Neon');
  assert.equal(plan.layout.cellPad,3);
  assert.deepEqual(plan.visibleCols,['subnet','name','range','ips','join']);
  assert.deepEqual(plan.trees[0].nodes[0].children,[257,258]);
  assert.equal(plan.trees[0].nodes[2].cidr,'192.0.2.128/25');
});

test('link review keeps section order and lists uneven IPv4 and IPv6 leaves in network order', async t => {
  const {uiDom} = await import('./helpers/ui-dom.js');
  const {initPlanLinks} = await import('../src/js/views/plan-links.js');
  const h = uiDom(t);
  const api = planner();
  // New sections are prepended. Keep the highest IPv4 section first.
  for (const [cidr,name] of [['10.0.0.0/24','Main'], ['2001:db8::/120','Lab'], ['192.168.50.0/24','Annex']]) {
    const {nodeId} = api.add({cidr,name});
    const {children} = api.split({nodeId});
    api.split({nodeId:children[0].id});
    api.setName({nodeId:children[1].id,name:'Reserve'});
  }
  const plan = api.getPlan();
  const {url} = await createMagicLink(plan,origin);
  const el = id => h.element('button',{id},document.body);
  const detail = el('link-detail'), action = el('link-action');
  for (const id of ['share-btn','share-url','link-title','link-message','link-dismiss']) el(id);
  const {promise,resolve} = Promise.withResolvers();
  Object.assign(el('plan-link'),{showModal:resolve,close(){}});
  h.install('history',{replaceState(){}});
  location.hash = new URL(url).hash;
  let loaded;
  initPlanLinks({revision:0,loadConfig(candidate){loaded=candidate;return {success:true};}});
  await promise;
  assert.deepEqual(detail.textContent.split('\n').map(line=>line.trim()), [
    '192.168.50.0/24 — Annex','192.168.50.0/26','192.168.50.64/26','192.168.50.128/25 Reserve',
    '2001:db8::/120 — Lab','2001:db8::/122','2001:db8::40/122','2001:db8::80/121 Reserve',
    '10.0.0.0/24 — Main','10.0.0.0/26','10.0.0.64/26','10.0.0.128/25 Reserve',
  ]);
  assert.equal(loaded,undefined);
  action.onclick();
  assert.deepEqual(loaded,plan);
});
