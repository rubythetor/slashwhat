import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { startSite, launchBrowser, openPlan } from './helpers.mjs';

let site, browser;
before(async () => { site = await startSite(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await site?.close(); });

// A real mousedown moves focus before click. Synthetic .click() skips that ordering.
test('editing then clicking Divide saves the name and divides with one click', async t => {
  const h = await openPlan(browser, site.url); t.after(() => h.context.close());
  await h.page.locator('.name-segment').click();
  await h.page.locator('input.name-edit').fill('Servers');
  await h.page.locator('.splitter-divide-link').click();
  assert.equal(await h.page.locator('tr[data-leaf-id]').count(), 2);
  assert.deepEqual(await h.page.locator('.name-segment').allTextContents(), ['Servers 1', 'Servers 2']);
  assert.deepEqual(h.errors, []);
});

for (const key of ['Enter', 'Escape']) {
  test(`${key} leaves keyboard focus on the edited name after rendering`, async t => {
    const h = await openPlan(browser, site.url); t.after(() => h.context.close());
    await h.page.locator('.name-segment').click();
    await h.page.locator('input.name-edit').fill('Servers');
    await h.page.locator('input.name-edit').press(key);
    assert.equal(await h.page.locator('.name-segment').evaluate(el => el === document.activeElement), true);
    assert.equal(await h.page.locator('.name-segment').textContent(), key === 'Enter' ? 'Servers' : 'name');
    assert.deepEqual(h.errors, []);
  });
}

test('collapsing a section preserves keyboard focus on its toggle', async t => {
  const h = await openPlan(browser, site.url); t.after(() => h.context.close());
  await h.page.locator('[data-action="collapse"]').focus();
  await h.page.locator('[data-action="collapse"]').press('Enter');
  assert.equal(await h.page.locator('tr[data-leaf-id]').count(), 0);
  assert.equal(await h.page.locator('[data-action="collapse"]').evaluate(el => el === document.activeElement), true);
  await h.page.keyboard.press('Enter');
  assert.equal(await h.page.locator('tr[data-leaf-id]').count(), 1);
});

test('settings dismiss when a row starts editing and the row receives the click', async t => {
  const h = await openPlan(browser, site.url); t.after(() => h.context.close());
  await h.page.locator('th[data-col="range"]').hover();
  await h.page.getByRole('button', { name: 'Range settings', exact: true }).click();
  assert.equal(await h.page.locator('.range-style-menu').count(), 1);
  await h.page.locator('.name-segment').click();
  assert.equal(await h.page.locator('.range-style-menu').count(), 0);
  assert.equal(await h.page.locator('input.name-edit').evaluate(el => el === document.activeElement), true);
});

test('clicking another editable field commits the first and opens the new editor', async t => {
  const h = await openPlan(browser, site.url); t.after(() => h.context.close());
  await h.page.locator('.name-segment').click();
  await h.page.locator('input.name-edit').fill('Servers');
  await h.page.locator('.header-name-text').click();
  assert.equal(await h.page.locator('input.name-edit').count(), 1);
  assert.equal(await h.page.locator('input.name-edit').evaluate(el => el === document.activeElement), true);
  await h.page.locator('input.name-edit').fill('Section name');
  await h.page.locator('input.name-edit').press('Enter');
  assert.equal(await h.page.locator('.header-name-text').textContent(), 'Section name');
  assert.equal(await h.page.locator('.name-segment').textContent(), 'Servers');
});

for (const key of ['Tab', 'Shift+Tab']) {
  test(`${key} commits then advances keyboard focus in the expected direction`, async t => {
    const h = await openPlan(browser, site.url); t.after(() => h.context.close());
    const focusIdentity = () => h.page.evaluate(() => {
      const el = document.activeElement;
      return [el.tagName, el.className, el.getAttribute('data-action'), el.getAttribute('data-forest-id')];
    });
    await h.page.locator('.header-name-text').focus();
    await h.page.keyboard.press(key);
    const expected = await focusIdentity();
    await h.page.locator('.header-name-text').click();
    await h.page.locator('input.name-edit').fill('Section name');
    await h.page.locator('input.name-edit').press(key);
    assert.deepEqual(await focusIdentity(), expected);
    assert.equal(await h.page.locator('.header-name-text').textContent(), 'Section name');
  });
}

test('a held pointer click is not swallowed while committing an edit', async t => {
  const h = await openPlan(browser, site.url); t.after(() => h.context.close());
  await h.page.locator('.name-segment').click();
  await h.page.locator('input.name-edit').fill('Long press');
  await h.page.locator('.splitter-divide-link').click({ delay: 200 });
  assert.equal(await h.page.locator('tr[data-leaf-id]').count(), 2);
});

for (const action of ['Save notes', 'Cancel editing']) {
  test(`${action} returns focus to the current notes control`, async t => {
    const h = await openPlan(browser, site.url); t.after(() => h.context.close());
    await h.page.locator('thead').hover();
    await h.page.locator('.col-restore-btn[data-col="notes"]').click();
    await h.page.locator('.notes-preview').click();
    await h.page.getByRole('textbox', { name: 'Notes text' }).fill('Retained notes');
    await h.page.getByRole('button', { name: action, exact: true }).click();
    assert.equal(await h.page.locator('.notes-preview').evaluate(el => el === document.activeElement), true);
    assert.equal(await h.page.locator('.notes-preview').textContent(), action === 'Save notes' ? 'Retained notes' : 'notes');
  });
}

test('file selection survives window focus returning before change', async t => {
  const h = await openPlan(browser, site.url); t.after(() => h.context.close());
  const selection = h.page.waitForEvent('filechooser');
  await h.page.locator('#load-config-btn').click();
  const chooser = await selection;
  await h.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(await h.page.locator('body > input[type="file"]').count(), 1);
  await chooser.setFiles('src/example.json');
  await h.page.waitForFunction(() => document.querySelectorAll('.forest-tree-body').length > 1);
  assert.equal(await h.page.locator('body > input[type="file"]').count(), 0);
  assert.deepEqual(h.errors, []);
});

test('cancelling file selection cleans up without changing the plan', async t => {
  const h = await openPlan(browser, site.url); t.after(() => h.context.close());
  const selection = h.page.waitForEvent('filechooser');
  await h.page.locator('#load-config-btn').click();
  const chooser = await selection;
  // Clearing the picker models its completion without selecting a file.
  await chooser.setFiles([]);
  await h.page.waitForFunction(() => !document.querySelector('body > input[type="file"]'));
  assert.equal(await h.page.locator('tr[data-leaf-id]').count(), 1);
  assert.deepEqual(h.errors, []);
});

test('the shipped CSP permits the injected analytics script and reporting connection', async t => {
  const h = await openPlan(browser, site.url); t.after(() => h.context.close());
  // Fulfill both analytics endpoints locally: exercise browser policy without telemetry.
  await h.page.route('https://static.cloudflareinsights.com/beacon.min.js', route =>
    route.fulfill({ contentType: 'text/javascript', body: 'window.testBeaconLoaded = true;' }));
  await h.page.route('https://cloudflareinsights.com/cdn-cgi/rum', route =>
    route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, body: 'ok' }));
  const response = await h.page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
      script.onload = resolve; script.onerror = () => reject(new Error('Beacon blocked'));
      document.head.appendChild(script);
    });
    const report = await fetch('https://cloudflareinsights.com/cdn-cgi/rum', { method: 'POST', body: 'test' });
    return { loaded: window.testBeaconLoaded, reported: report.ok };
  });
  assert.deepEqual(response, { loaded: true, reported: true });
  assert.deepEqual(h.errors, []);
});

// Dismissing an editor must not consume the action that dismissed it.
test('clicking Divide outside Notes cancels the draft and divides on the first click', async t => {
  const h = await openPlan(browser, site.url); t.after(() => h.context.close());
  await h.page.locator('thead').hover();
  await h.page.locator('.col-restore-btn[data-col="notes"]').click();
  await h.page.locator('.notes-preview').click();
  await h.page.getByRole('textbox', { name: 'Notes text' }).fill('discard me');
  await h.page.locator('.splitter-divide-link').click();
  assert.equal(await h.page.locator('.notes-popup').count(), 0);
  assert.equal(await h.page.locator('tr[data-leaf-id]').count(), 2);
  assert.deepEqual(await h.page.locator('.notes-preview').allTextContents(), ['notes', 'notes']);
});

// Text-based settings need the same focus return contract as option buttons.
test('applying a global VLAN template returns focus to its settings control', async t => {
  const h=await openPlan(browser,site.url);t.after(()=>h.context.close());
  await h.page.locator('thead').hover();
  await h.page.locator('.col-restore-btn[data-col="vlan"]').click();
  await h.page.locator('th[data-col="vlan"]').hover();
  await h.page.getByRole('button',{name:'VLAN settings',exact:true}).click();
  const input=h.page.getByRole('textbox',{name:'Global VLAN template'});
  await input.fill('{o3}+100');await input.press('Enter');
  assert.equal(await h.page.getByRole('button',{name:'VLAN settings',exact:true}).evaluate(el=>el===document.activeElement),true);
  assert.deepEqual(h.errors,[]);
});

// Saving an inline draft replaces the row before its bucket click bubbles.
test('opening row colors after an edit anchors to the replacement button', async t => {
  const h=await openPlan(browser,site.url);t.after(()=>h.context.close());
  await h.page.locator('.color-mode-label').click();
  await h.page.getByRole('button',{name:'Manual',exact:true}).click();
  await h.page.locator('.name-segment').click();
  await h.page.locator('input.name-edit').fill('Color me');
  await h.page.locator('.color-bucket').click();
  assert.equal(await h.page.locator('.color-bucket').getAttribute('aria-expanded'),'true');
  await h.page.keyboard.press('Escape');
  assert.equal(await h.page.locator('.color-bucket').evaluate(el=>el===document.activeElement),true);
});

// Dismissal should not steal the focus the browser just gave another text field.
test('clicking Add subnet outside Notes leaves the destination input focused', async t => {
  const h=await openPlan(browser,site.url);t.after(()=>h.context.close());
  await h.page.locator('thead').hover();
  await h.page.locator('.col-restore-btn[data-col="notes"]').click();
  await h.page.locator('.notes-preview').click();
  await h.page.locator('.forest-input').click();
  assert.equal(await h.page.locator('.forest-input').evaluate(el=>el===document.activeElement),true);
});

test('offline GUI, console and direct JavaScript share one plan and history', async t => {
  const { context, page, errors } = await openPlan(browser, site.url);
  t.after(() => context.close());
  await context.setOffline(true);
  const nodeId = await page.evaluate(() => window.slashwhat.getSubnets()[0].nodeId);
  await page.locator('#ai-link').click();
  assert.equal(await page.locator('#splitter').isVisible(), false);
  const command = [{ action: 'setName', nodeId, name: '<b>Lab</b>' }, { action: 'split', nodeId }];
  await page.locator('#ai-input').fill(JSON.stringify(command));
  await page.locator('#ai-preview').click();
  await page.locator('#ai-details').click();
  const preview = JSON.parse(await page.locator('#ai-output').inputValue());
  assert.equal(preview.plan.trees[0].nodes.length, 3);
  await page.locator('#ai-apply').click();
  assert.deepEqual(await page.evaluate(() => window.slashwhat.getPlan()), preview.plan);
  await page.locator('#ai-link').click();
  assert.equal(await page.locator('.name-segment b').count(), 0);
  assert.equal(await page.locator('tr[data-leaf-id]').count(), 2);
  await page.keyboard.press('Control+z');
  assert.equal(await page.locator('tr[data-leaf-id]').count(), 1);
  await page.evaluate(() => window.slashwhat.redo());
  assert.equal(await page.locator('tr[data-leaf-id]').count(), 2);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.locator('#ai-link').click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
});

test('first visit supports preview invalidation, direct edits and a GUI join', async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(site.url);
  await page.locator('#ai-link').click();
  assert.equal(await page.locator('#ai-input').inputValue(),'');
  await page.locator('#ai-input').fill('{"action":"add","cidr":"192.0.2.0/24"}');
  await page.locator('#ai-preview').click();
  assert.equal(await page.locator('#ai-apply').isEnabled(), true);
  const before = await page.evaluate(() => {
    const api = window.slashwhat;
    const { nodeId } = api.add({ cidr: '2001:db8::/64' });
    const original = api.getPlan();
    api.split({ nodeId });
    return original;
  });
  assert.equal(await page.locator('#ai-apply').isDisabled(), true);
  await page.locator('#ai-link').click();
  await page.locator('.splitter-join-cell.mergeable').click();
  assert.deepEqual(await page.evaluate(() => window.slashwhat.getPlan()), before);
});

test('direct agent page is readable without JavaScript and serves machine-readable discovery', async t => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(site.url + '/ai');
  const instructions = page.getByRole('link', {name:'AI instructions — read first'});
  assert.ok(await instructions.isVisible());
  assert.equal(await instructions.getAttribute('href'),'/ai-instructions');
  assert.equal(await page.locator('#ai-input').inputValue(),'');
  assert.equal(await page.locator('#ai-link').getAttribute('href'), '/');
  for (const file of ['/llms.txt', '/ai/schema.json', '/ai/examples.json']) {
    const response = await context.request.get(site.url + file);
    assert.equal(response.status(), 200);
    if (file.endsWith('.json')) assert.ok(await response.json());
    else assert.match(await response.text(), /SlashWhat/);
  }
});

test('direct agent entry supports local downloads and back/forward preserves redo', async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(site.url + '/ai');
  await page.waitForURL(site.url + '/ai');
  assert.equal(await page.locator('#ai-link').innerText(), 'Planner');
  await page.locator('#ai-input').fill('{"action":"add","cidr":"192.0.2.0/24"}');
  await page.locator('#ai-preview').click();
  await page.locator('#ai-apply').click();
  for (const [id, filename] of [['save-config-btn', 'slashwhat-config.json'], ['export-csv-btn', 'slashwhat-export.csv']]) {
    const download = page.waitForEvent('download');
    await page.locator('#' + id).click();
    assert.equal((await download).suggestedFilename(), filename);
  }
  await page.locator('#ai-undo').click();
  await page.locator('#ai-link').click();
  assert.equal(page.url(), site.url + '/');
  await page.goBack();
  assert.equal(page.url(), site.url + '/ai');
  await page.locator('#ai-redo').click();
  await page.goForward();
  assert.equal(page.url(), site.url + '/');
  assert.equal(await page.evaluate(() => window.slashwhat.getSubnets()[0].cidr), '192.0.2.0/24');
  await page.goBack();
  await page.locator('#ai-input').fill('{"action":"split","nodeId":0}');
  await page.locator('#ai-preview').click();
  assert.ok(await page.locator('#ai-apply').isEnabled());
  const [manual] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', {name:'AI instructions — read first'}).click()]);
  await manual.waitForLoadState();
  assert.equal(new URL(manual.url()).pathname.replace(/\/$/,''), '/ai-instructions');
  assert.match(await manual.locator('body').innerText(), /window.slashwhat/);
  await manual.close();
  await page.locator('#ai-apply').click();
  assert.equal(await page.evaluate(() => window.slashwhat.getSubnets().length),2);
  await page.locator('#ai-undo').click();
  assert.equal(await page.evaluate(() => window.slashwhat.getSubnets().length),1);
  const picker = page.waitForEvent('filechooser');
  await page.locator('#load-config-btn').click();
  await (await picker).setFiles('src/example.json');
  await page.waitForFunction(() => window.slashwhat.getPlan().trees.length > 1);
  await page.locator('#ai-undo').click();
  assert.equal(await page.evaluate(() => window.slashwhat.getPlan().trees.length), 1);
});
