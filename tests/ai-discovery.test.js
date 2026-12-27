import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actions, readCommand } from '../src/js/api/commands.js';
import { createApplication } from '../src/js/api/application.js';
import { serializeForest } from '../src/js/core/config.js';
import { getEntries, clearForest } from '../src/js/core/forest.js';
import { setNextNodeId } from '../src/js/core/splitter.js';
import { execFileSync } from 'node:child_process';

const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('agent console starts empty and links to a separate manual', () => {
  const root = read('index.html');
  assert.match(root, /href="\/ai">AI<\/a>/);
  const html = execFileSync('sh', ['ci/build-dist.sh', '--agent-page'], { input: root, encoding: 'utf8' });
  assert.match(html, /<section id="ai-panel"[^>]*>/);
  assert.doesNotMatch(html.match(/<section id="ai-panel"[^>]*>/)[0], /hidden/);
  assert.match(html, /id="splitter"[^>]+hidden/);
  assert.match(html, /href="\/">Planner<\/a>/);
  assert.match(html, /src="\/js\/main.js"/);
  const panel = html.split('id="ai-panel"')[1].split('</section>')[0];
  assert.match(panel, /href="\/ai-instructions"/);
  assert.ok(panel.indexOf('/ai-instructions') < panel.indexOf('id="ai-input"'));
  assert.doesNotMatch(panel, /<details|expectedRevision|localStorage|self-contained|<h[1-6]/);
  assert.match(panel, /<textarea id="ai-input"[^>]*><\/textarea>/);
  assert.doesNotMatch(panel, /href="\/ai\/(schema|examples)\.json"/);
  for (const path of ['/ai-instructions', '/ai/schema.json', '/ai/examples.json']) {
    assert.ok(read('llms.txt').includes(path));
    assert.ok(read('ai-instructions/index.html').includes(path) || panel.includes(path));
  }
});

test('standalone instructions cover every command and file operation without booting a planner', () => {
  const manual = read('ai-instructions/index.html');
  assert.doesNotMatch(manual, /<script|<iframe|<link[^>]+stylesheet/i);
  for (const key of [...Object.keys(actions), 'IPv4', 'IPv6', 'window.slashwhat', 'localStorage',
    'slashwhat-config.json', 'slashwhat-export.csv', 'expectedRevision', '/ai/examples.json', '/ai/schema.json']) {
    assert.ok(manual.includes(key),key);
  }
});

test('machine-readable command variants match the live registry and reject extra fields', () => {
  const schema = JSON.parse(read('ai/schema.json'));
  const variants = schema.$defs.command.oneOf;
  assert.deepEqual(variants.map(v => v.properties.action.const).sort(), Object.keys(actions).sort());
  for (const variant of variants) {
    const fields = actions[variant.properties.action.const].split(' ');
    assert.equal(variant.additionalProperties, false);
    assert.deepEqual(Object.keys(variant.properties).sort(), ['action', ...fields.map(f => f.replace('?', ''))].sort());
    assert.deepEqual(variant.required.sort(), ['action', ...fields.filter(f => !f.endsWith('?'))].sort());
  }
});

test('published examples run in sequence and preview never changes the current plan', () => {
  for (const { steps, expectedLeaves, expectedVlans, expectedOverlaps } of JSON.parse(read('ai/examples.json')).workflows) {
    clearForest();
    setNextNodeId(0);
    const settings = {};
    const { api } = createApplication({
      snapshot() {
        const plan = serializeForest(getEntries(), [], [], settings);
        delete plan.exportedAt;
        return JSON.stringify(plan);
      },
      applySettings: updates => Object.assign(settings, updates),
      schedule() {}, render() {},
    });
    for (const step of steps) {
      const batch = Array.isArray(step);
      for (const command of batch ? step : [step]) readCommand(command);
      const before = api.getPlan();
      const preview = api.preview(step);
      assert.ok(preview.success, preview.error?.message);
      assert.deepEqual(api.getPlan(), before);
      const result = (batch ? api.batch : api.execute)(step, { expectedRevision: preview.revision });
      assert.equal(result.changed, true);
      assert.deepEqual(api.getPlan(), preview.plan);
    }
    assert.equal(api.getSubnets().length, expectedLeaves);
    if (expectedVlans) assert.deepEqual(api.getSubnets().map(row => row.vlan.value), expectedVlans);
    assert.deepEqual(api.getOverlaps().sort(), expectedOverlaps ?? []);
  }
});

test('guide workflows use reviewed Planner actions for both IP families', () => {
  const {contractVersion,workflows} = JSON.parse(read('ai/examples.json'));
  for (const family of ['192.0.2.0/24','2001:db8::/63']) {
    const workflow = workflows.find(w => w.steps[0]?.cidr === family);
    clearForest();
    setNextNodeId(0);
    const {api} = createApplication({
      snapshot: () => JSON.stringify(serializeForest(getEntries(),[],[],{})),
      applySettings() {}, render() {}, schedule() {},
    });
    assert.equal(contractVersion,api.contractVersion);
    assert.equal(api.help().contractVersion,contractVersion);
    for (const step of workflow.steps) {
      const preview = api.propose(step);
      assert.ok(api.apply(preview.proposalId).success);
    }
    assert.equal(api.inspect().summary.leaves,workflow.expectedLeaves);
  }
});

test('guide provides navigable headings and a command table, separate from the console', () => {
  const manual = read('ai-instructions/index.html');
  assert.ok(manual.includes('<h1>SlashWhat AI instructions</h1>'));
  assert.ok(manual.includes('<ol>') && manual.includes('<h2>Commands</h2>'));
  const table = manual.split('<table>')[1].split('</table>')[0];
  for (const action of Object.keys(actions)) assert.ok(table.includes('<code>' + action + '</code>'),action);
  const variants = JSON.parse(read('ai/schema.json')).$defs.command.oneOf;
  const fields = action => variants.find(v => v.properties.action.const === action).properties;
  assert.match(fields('add').name.description,/section/i);
  assert.match(fields('setName').name.description,/subnet/i);
});
