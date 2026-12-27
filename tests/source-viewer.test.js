import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadModuleSource } from '../src/js/ui/source-loader.js';

// A static host can return HTTP 200 for a missing module by serving the homepage.
test('rejects successful HTML fallback and tries the production source path', async () => {
  const requests = [];
  const body = 'export const subnet = true;';
  const source = await loadModuleSource('core/subnet.js', async url => {
    requests.push(url);
    const dev = url.startsWith('/js/');
    return { ok: true, headers: { get: () => dev ? 'text/html' : 'text/javascript' }, text: async () => dev ? '<!DOCTYPE html><html>Homepage</html>' : body };
  });
  assert.equal(source, body);
  assert.deepEqual(requests, ['/js/core/subnet.js', '/source/js/core/subnet.js']);
});

test('rejects HTML mislabeled as JavaScript, wrong media types, empty and failed responses', async () => {
  for (const [ok, type, body] of [
    [true, 'text/javascript', '/*! copyright */\n<!DOCTYPE html><html>'],
    [true, 'image/png', 'binary'], [true, 'text/javascript', ''], [false, 'text/javascript', 'export {}'],
  ]) {
    await assert.rejects(loadModuleSource('core/config.js', async () => ({ ok, headers: { get: () => type }, text: async () => body })), /Could not load/);
  }
});

test('accepts a dev module and refuses paths outside listed source groups', async () => {
  let calls = 0;
  const fetcher = async () => { calls++; return { ok: true, headers: { get: () => 'application/javascript; charset=utf-8' }, text: async () => 'export {};' }; };
  assert.equal(await loadModuleSource('views/table-events.js', fetcher), 'export {};');
  assert.equal(calls, 1);
  await assert.rejects(loadModuleSource('../../private.js', fetcher), /Invalid source path/);
  assert.equal(calls, 1);
});

// Comments can discuss HTML without making a JavaScript resource a fallback document.
test('accepts real module source with HTML examples in its comments', async () => {
  const body = readFileSync(new URL('../src/js/ui/simple-mode.js', import.meta.url), 'utf8');
  assert.equal(await loadModuleSource('ui/simple-mode.js', async () => ({
    ok: true, headers: { get: () => 'text/javascript' }, text: async () => body,
  })), body);
});
