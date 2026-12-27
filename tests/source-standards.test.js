// Mechanical checks for the project conventions that a reviewer should
// never have to police by hand. Zero dependencies, like every other test.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../src/', import.meta.url).pathname;
const MAX_LINES = 300;
const LICENSE = '/*! © 2026 slashwhat. MIT License. */';
// Frozen on purpose: it reproduces old VLAN arithmetic and must not be edited.
const FROZEN = new Set(['js/core/vlan-macro-legacy.js']);

// Every stylesheet and script under src/, as paths relative to it.
function sourceFiles(dir = '') {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(js|css)$/.test(entry.name) ? [path] : [];
  });
}

const files = sourceFiles().map(path => ({ path, lines: readFileSync(join(ROOT, path), 'utf8').split('\n') }));

describe('source standards', () => {
  it('finds the source tree', () => {
    assert.ok(files.length > 80, `only ${files.length} files found`);
  });

  it(`no source file exceeds ${MAX_LINES} lines`, () => {
    const oversized = files.filter(file => file.lines.length - 1 > MAX_LINES)
      .map(file => `${file.path} (${file.lines.length - 1})`);
    assert.deepEqual(oversized, []);
  });

  it('every source file starts with the license header', () => {
    const missing = files.filter(file => file.lines[0] !== LICENSE).map(file => file.path);
    assert.deepEqual(missing, []);
  });

  it('every top-level function is introduced by a comment explaining why it exists', () => {
    const uncommented = [];
    for (const file of files.filter(f => f.path.endsWith('.js') && !FROZEN.has(f.path))) {
      file.lines.forEach((line, index) => {
        if (!/^(export )?(async )?function \w/.test(line)) return;
        if (!/^\s*(\/\/|\*\/|\*)/.test(file.lines[index - 1] ?? '')) uncommented.push(`${file.path}:${index + 1}`);
      });
    }
    assert.deepEqual(uncommented, []);
  });

  it('no console logging ships in source', () => {
    const offenders = [];
    for (const file of files.filter(f => f.path.endsWith('.js'))) {
      file.lines.forEach((line, index) => {
        if (/console\.(log|debug)\(/.test(line)) offenders.push(`${file.path}:${index + 1}`);
      });
    }
    assert.deepEqual(offenders, []);
  });
});
