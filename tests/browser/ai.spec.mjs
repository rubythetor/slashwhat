import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { startSite, launchBrowser, openPlan } from './helpers.mjs';

let site, browser;
before(async () => { site = await startSite(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await site?.close(); });
import {readFile} from 'node:fs/promises';

test('native controls review a split, transfer to Planner and preserve history', async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(site.url + '/ai');
  const el = key => page.locator('#ai-' + key);
  const result = async () => JSON.parse(await el('output').inputValue());
  assert.equal((await result()).summary.leaves,0);
  await el('replace').press('Enter');
  const cmd = [{action:'add',cidr:'192.0.2.0/24'}, {action:'split',nodeId:0},
    {action:'editNode',nodeId:1,label:'Staff'}, {action:'split',nodeId:2}];
  await page.keyboard.insertText(JSON.stringify(cmd));
  await page.keyboard.press('Enter');
  assert.ok(await el('apply').isDisabled());
  await el('preview').press('Enter');
  assert.equal((await result()).summary.leaves,3);
  assert.equal((await result()).plan,undefined);
  await el('details').click();
  assert.equal((await result()).plan.trees[0].nodes.length,5);
  await el('apply').press('Enter');
  assert.match(await el('status').innerText(),/Applied/);
  await el('inspect').click();
  assert.equal((await result()).leaves[0].name,'Staff');
  assert.deepEqual((await result()).leaves.map(row=>row.usableHosts),['126','62','62']);
  await el('link').click();
  assert.equal(await page.locator('tr.ai-changed').count(),3);
  assert.match(await el('review').innerText(),/3/);
  await el('link').click();
  await el('undo').click();
  await el('redo').click();
  await el('inspect').click();
  assert.equal((await result()).leaves[0].name,'Staff');
  await el('input').fill('{"action":"add","cidr":"192.0.2.0/27"}');
  await el('preview').click();
  assert.equal((await result()).error.code,'OVERLAP');
  assert.ok(await el('apply').isDisabled());
  await el('allow-overlap').check();
  await el('preview').click();
  assert.ok(await el('apply').isEnabled());
  await el('link').click();
  await el('link').click();
  assert.ok(await el('apply').isDisabled());
  assert.deepEqual(errors,[]);
});

test('AI exposes compact results and the same file controls without human navigation', async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(site.url + '/ai');
  const text = await page.locator('body').innerText();
  const output = await page.locator('#ai-output').inputValue();
  t.diagnostic('Visible characters ' + text.length + ', initial result ' + output.length);
  assert.ok(text.length < 300);
  assert.equal(await page.locator('#ai-input').inputValue(),'');
  assert.equal(await page.locator('#ai-panel a').first().innerText(),'AI instructions — read first');
  assert.equal(output, JSON.stringify(JSON.parse(output)));
  for (const sel of ['.app-header','.app-footer','.theme-toggle-wrapper','.mode-toggle-wrapper']) {
    assert.equal(await page.locator(sel).isVisible(),false);
  }
  for (const sel of ['#save-config-btn','#load-config-btn','#export-csv-btn','#reset-btn','.load-example-link','#ai-link']) {
    assert.ok(await page.locator(sel).isVisible(),sel);
  }
  await page.locator('#ai-link').click();
  assert.ok(await page.locator('.app-header #save-config-btn').isVisible());
  assert.ok(await page.locator('.app-footer .load-example-link').isVisible());
  await page.goBack();
  await page.locator('.load-example-link').click();
  await page.waitForFunction(() => window.slashwhat.getSubnets().length > 1);
  const plan = await page.evaluate(() => window.slashwhat.getPlan());
  const save = page.waitForEvent('download');
  await page.locator('#save-config-btn').click();
  const file = await (await save).path();
  const csv = page.waitForEvent('download');
  await page.locator('#export-csv-btn').click();
  const report = await readFile(await (await csv).path(),'utf8');
  assert.ok(report.startsWith('\ufeffSubnet'));
  for (const row of await page.evaluate(() => window.slashwhat.getSubnets())) assert.ok(report.includes(row.cidr));
  page.once('dialog', d => d.accept());
  await page.locator('#reset-btn').click();
  assert.equal(await page.evaluate(() => window.slashwhat.getSubnets().length),0);
  const picker = page.waitForEvent('filechooser');
  await page.locator('#load-config-btn').click();
  await (await picker).setFiles(file);
  await page.waitForFunction(() => window.slashwhat.getSubnets().length > 1);
  assert.deepEqual(await page.evaluate(() => window.slashwhat.getPlan()),plan);
  await page.locator('#ai-undo').click();
  assert.equal(await page.evaluate(() => window.slashwhat.getSubnets().length),0);
  await page.locator('#ai-redo').click();
  assert.deepEqual(await page.evaluate(() => window.slashwhat.getPlan()),plan);
});

test('AI rejects old allocation commands and round trips a shared plan without extra files', async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(3500);
  await page.goto(site.url + '/ai');
  assert.equal(await page.locator('#ai-inventory,#ai-template-save,#ai-template-load').count(),0);
  await page.locator('#ai-input').fill(JSON.stringify({action:'allocate',parent:{cidr:'192.0.2.0/24'},
    networks:[{ref:'staff',hosts:42}]}));
  await page.locator('#ai-preview').click();
  assert.equal(await page.locator('#ai-apply').isDisabled(),true);
  assert.equal(JSON.parse(await page.locator('#ai-output').inputValue()).success,false);
  const plan = await page.evaluate(() => {
    const api = window.slashwhat;
    const {nodeId} = api.add({cidr:'192.0.2.0/24'});
    const {children} = api.split({nodeId});
    api.editNode({nodeId:children[0].id,label:'Staff',notes:'HQ'});
    return api.getPlan();
  });
  assert.equal(plan.version,3);
  const download = page.waitForEvent('download');
  const result = await page.evaluate(() => window.slashwhat.exportCsv());
  const report = await readFile(await (await download).path(),'utf8');
  assert.equal(result.text,report);
  const gui = page.waitForEvent('download');
  await page.locator('#export-csv-btn').click();
  assert.equal(await readFile(await (await gui).path(),'utf8'),report);
  const loaded = await page.evaluate(() => window.slashwhat.loadConfig(window.slashwhat.getPlan()));
  assert.equal(loaded.success,true);
  assert.equal(loaded.changed,false);
  const save = page.waitForEvent('download');
  await page.locator('#save-config-btn').click();
  const file = await (await save).path();
  page.once('dialog', d => d.accept());
  await page.locator('#reset-btn').click();
  assert.equal(await page.evaluate(() => window.slashwhat.getSubnets().length),0);
  const picker = page.waitForEvent('filechooser');
  await page.locator('#load-config-btn').click();
  await (await picker).setFiles(file);
  await page.waitForFunction(() => window.slashwhat.getSubnets().length === 2);
  assert.deepEqual(await page.evaluate(() => window.slashwhat.getPlan()),plan);
  assert.equal(await page.evaluate(() => window.slashwhat.exportCsv().text),report);
});

test('console keeps native controls at narrow and wide widths without changing Planner styles', async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await page.setViewportSize({width:1600,height:800});
  await page.goto(site.url + '/');
  const buttonStyle = () => page.locator('#save-config-btn').evaluate(button => {
    const style = getComputedStyle(button);
    return [style.display, style.fontFamily, style.backgroundColor, style.borderStyle];
  });
  const original = await buttonStyle();
  const consoleLink = page.getByRole('link', { name:'Open AI agent console', exact:true });
  assert.equal(await consoleLink.getAttribute('title'), 'Open AI agent console');
  await page.locator('#ai-link').click();
  await page.locator('#ai-controls #save-config-btn').waitFor();
  assert.equal(await page.locator('#ai-link').getAttribute('aria-label'), 'Planner');
  for (const width of [320, 1600]) {
    await page.setViewportSize({width, height:800});
    const layout = await page.evaluate(() => {
      const panel = document.querySelector('#ai-panel');
      const labels = [...panel.querySelectorAll('label')];
      return {
        left: panel.getBoundingClientRect().left,
        fits: document.documentElement.scrollWidth <= innerWidth,
        plain: labels.every(label => getComputedStyle(label).fontWeight === '400'),
        native: [...panel.querySelectorAll('button')].every(button =>
          getComputedStyle(button).appearance === 'auto' && getComputedStyle(button).borderStyle !== 'none'),
      };
    });
    assert.ok(layout.left <= 10 && layout.fits && layout.plain && layout.native, JSON.stringify(layout));
  }
  await page.locator('#ai-link').click();
  assert.ok(await consoleLink.isVisible());
  assert.deepEqual(await buttonStyle(),original);
});

test('the human AI tab links to the instructions and working console', async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(site.url + '/docs.html');
  await page.getByRole('tab', {name:'AI', exact:true}).click();
  const guide = page.locator('#panel-ai');
  assert.ok(await guide.isVisible());
  assert.equal(await page.locator('#panel-api').isVisible(),false);
  const [manual] = await Promise.all([page.waitForEvent('popup'),
    guide.getByRole('link', {name:'AI instructions'}).click()]);
  await manual.locator('#ai-instructions').waitFor();
  await manual.close();
  await guide.getByRole('link', {name:'AI interface', exact:true}).click();
  await page.locator('#ai-input').waitFor();
  assert.equal(await page.locator('#ai-input').inputValue(),'');
});

test('copying the guide into the console creates four named networks in one undo step', async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(site.url + '/ai');
  const [manual] = await Promise.all([page.waitForEvent('popup'), page.locator('#ai-panel a').first().click()]);
  await manual.setViewportSize({width:320,height:800});
  await manual.getByRole('heading',{name:'Commands',exact:true}).waitFor();
  assert.ok(await manual.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const el = key => page.locator('#ai-' + key);
  const result = async () => JSON.parse(await el('output').inputValue());
  for (const i of [1,2,3]) {
    await el('input').fill(await manual.locator('#batch-' + i).textContent());
    assert.ok(await el('apply').isDisabled());
    await el('preview').click();
    const preview = await result();
    assert.equal(preview.revision,0);
    assert.equal(preview.wouldChange,true);
    await el('details').click();
  }
  const draft = await result();
  assert.deepEqual(draft.leaves.map(l => [l.name,l.vlan.value,l.usableHosts]), [
    ['Staff',100,'62'],['Guests',101,'62'],['Phones',102,'62'],['Printers',103,'62'],
  ]);
  await el('apply').click();
  assert.equal((await result()).revision,1);
  await el('plan').click();
  assert.deepEqual(await result(),draft.plan);
  await el('undo').click();
  await el('subnets').click();
  assert.deepEqual(await result(),[]);
});
