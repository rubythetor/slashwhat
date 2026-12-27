import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// Exercise the actual gate so newly added, unimported modules cannot hide from totals.
for (const omitModule of [false, true]) {
  test(`coverage inventory ${omitModule ? 'rejects a missing module' : 'accepts the full production tree'}`, t => {
    const scratch = mkdtempSync(join(tmpdir(), 'slashwhat-coverage-'));
    t.after(() => rmSync(scratch, { recursive: true, force: true }));
    const files = readdirSync('src/js', { recursive: true }).filter(path => path.endsWith('.js'));
    if (omitModule) files.splice(files.indexOf('main.js'), 1);
    const report = join(scratch, 'coverage.info');
    writeFileSync(report, files.map(path => `SF:src/js/${path}\nend_of_record`).join('\n'));
    const result = spawnSync(process.execPath, ['ci/check-coverage-files.js', report], { encoding: 'utf8' });
    assert.equal(result.status, omitModule ? 1 : 0);
    if (omitModule) assert.match(result.stderr, /main\.js/);
    else assert.match(result.stdout, /all \d+ production modules included/);
  });
}
