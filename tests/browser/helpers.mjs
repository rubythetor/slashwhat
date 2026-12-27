import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';

// Browser tests use a private loopback origin and never contact a live site.
export async function startSite() {
  const root = resolve(process.env.TEST_SITE_ROOT || 'src');
  // Exercise the shipped script policy instead of silently testing without CSP.
  const headers = await readFile(resolve(root, '_headers'), 'utf8');
  const csp = headers.match(/^\s+Content-Security-Policy: (.+)$/m)?.[1];
  // Use Docker's entry filter in source mode. Built tests must serve the actual artifact.
  const guide = process.env.TEST_SITE_ROOT ? null : execFileSync('sh', ['ci/build-dist.sh', '--agent-page'],
    { input: await readFile(resolve(root, 'index.html')) });
  const types = { '.txt': 'text/plain', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
  const server = createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://local').pathname);
    if (['/ai', '/ai-instructions'].includes(pathname)) {
      response.writeHead(301, { Location: pathname + '/' }).end();
      return;
    }
    const path = resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname));
    if (!path.startsWith(root + '/')) { response.writeHead(403).end(); return; }
    try {
      const body = guide && path === resolve(root, 'ai/index.html') ? guide : await readFile(path);
      response.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store', ...(csp ? { 'Content-Security-Policy': csp } : {}) }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

// The optional runner lives outside production and the dependency-free unit suite.
export async function launchBrowser() {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  return chromium.launch(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {});
}

// Fresh contexts isolate test plans, preferences and autosaves from the user's browser.
export async function openPlan(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  await context.addInitScript(() => {
    localStorage.setItem('slashwhat-hero-seen', 'true');
    localStorage.setItem('slashwhat-simple-mode', 'false');
  });
  const page = await context.newPage();
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await page.locator('.forest-input').fill('192.0.2.0/24');
  await page.locator('.forest-input').press('Enter');
  await page.locator('.forest-tree-body').waitFor();
  return { page, context, errors };
}
