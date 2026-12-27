import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startSite, launchBrowser } from './helpers.mjs';

let site, browser;
before(async () => { site = await startSite(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await site?.close(); });

async function open(t, path) {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  await page.goto(site.url + path);
  return page;
}

async function download(page,id) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
  const text = await readFile(await file.path(),'utf8');
  if (id === '#export-csv-btn') {
    assert.equal(file.suggestedFilename(),'slashwhat-export.csv');
    assert.match(text,/192\.0\.2\.0/);
    return text;
  }
  assert.equal(file.suggestedFilename(),'slashwhat-config.json');
  const plan = JSON.parse(text);
  assert.equal(plan.version,3);
  assert.ok(plan.exportedAt);
  delete plan.exportedAt;
  return plan;
}

test('AI and Planner share the same portable snapshot with review, cancel, Undo and unchanged downloads',async t=>{
  const agent=await open(t,'/ai');
  const commands=[{action:'add',cidr:'192.0.2.0/24',name:'HQ <img>'},{action:'split',nodeId:0},
    {action:'setName',nodeId:1,name:'Gäste'},{action:'setGlobalVlan',template:'{seq 10:1}'},
    {action:'setDisplay',theme:'Ocean',columns:['subnet','name','vlan','hosts','join'],hosts:'raw',cellPad:6}];
  await agent.locator('#ai-input').fill(JSON.stringify(commands));
  await agent.locator('#ai-preview').click();
  await agent.locator('#ai-apply').click();
  const plan=await download(agent,'#save-config-btn');
  const csv=await download(agent,'#export-csv-btn');
  assert.equal(plan.colorConfig.theme,'Ocean');
  await agent.locator('#share-btn').click();
  await agent.locator('#share-url').waitFor();
  const url=await agent.locator('#share-url').inputValue();
  assert.ok(url.startsWith(site.url+'/#p1='));
  assert.equal(url,(await agent.evaluate(()=>window.slashwhat.createLink())).url);
  const human=await open(t,'/');
  const original=await human.evaluate(()=>{
    window.slashwhat.add({cidr:'198.51.100.0/24'});
    return window.slashwhat.getPlan();
  });
  const current=()=>human.evaluate(()=>window.slashwhat.getPlan());
  const dialog=human.getByRole('dialog');
  const visit=async()=>{
    await human.goto(url);
    await dialog.getByRole('button',{name:'Load plan'}).waitFor();
    assert.equal(human.url(),site.url+'/');
    assert.match(await dialog.innerText(),/HQ <img>/);
    assert.equal(await dialog.locator('img').count(),0);
  };
  await visit();
  assert.deepEqual(await current(),original);
  await dialog.getByRole('button',{name:'Cancel'}).click();
  assert.deepEqual(await current(),original);
  await visit();
  await dialog.getByRole('button',{name:'Load plan'}).click();
  assert.deepEqual(await current(),plan);
  // The first plan can still be fading out the empty-state hero.
  await human.locator('.splitter-table[data-color-theme="Ocean"]').waitFor();
  assert.deepEqual(await human.locator('.col-labels-row th[data-col]').evaluateAll(
    headers=>headers.map(th=>th.dataset.col)),['subnet','name','vlan','hosts','join']);
  assert.deepEqual(await download(human,'#save-config-btn'),plan);
  assert.equal(await download(human,'#export-csv-btn'),csv);
  await human.locator('#share-btn').click();
  await human.locator('#share-url').waitFor();
  assert.equal(await human.locator('#share-url').inputValue(),url);
  await human.keyboard.press('Escape');
  await human.evaluate(()=>window.slashwhat.undo());
  assert.deepEqual(await current(),original);
  await human.evaluate(()=>window.slashwhat.redo());
  assert.deepEqual(await current(),plan);
});

test('direct arrival reviews before load and rejects stale and corrupt links',async t=>{
  const sender=await open(t,'/');
  const {url}=await sender.evaluate(()=>{
    window.slashwhat.add({cidr:'2001:db8::/64'});
    return window.slashwhat.createLink();
  });
  const page=await open(t,url.slice(site.url.length));
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Load plan'}).waitFor();
  assert.equal(await page.evaluate(()=>window.slashwhat.getSubnets().length),0);
  await page.evaluate(()=>window.slashwhat.add({cidr:'10.0.0.0/8'}));
  await dialog.getByRole('button',{name:'Load plan'}).click();
  assert.match(await dialog.innerText(),/changed/i);
  await page.keyboard.press('Escape');
  await page.goto(site.url+'/#p1=invalid');
  await dialog.getByText(/invalid/i).first().waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Load plan'}).count(),0);
  assert.equal(await page.evaluate(()=>window.slashwhat.getSubnets()[0].cidr),'10.0.0.0/8');
});

test('the displayed Simple mode preview matches the applied layout and preserves Advanced order',async t=>{
  const page=await open(t,'/ai');
  const result=await page.evaluate(()=>{
    const api=window.slashwhat;
    api.add({cidr:'10.2.0.0/16'});
    api.setDisplay({layout:'advanced',columns:['vlan','range','subnet','join'],theme:'Excel'});
    const advanced=api.getPlan();
    const preview=api.propose({action:'setDisplay',layout:'simple'});
    const draft=api.details(preview.proposalId).plan;
    api.apply(preview.proposalId);
    const applied=api.getPlan();
    api.undo();
    return {advanced,draft,applied,undone:api.getPlan()};
  });
  assert.deepEqual(result.draft,result.applied);
  assert.deepEqual(result.advanced,result.undone);
});
