import { readdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

// V8 omits modules never imported by tests; reject that silent denominator shrink.
function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : path.endsWith('.js') ? [resolve(path)] : [];
  });
}
const report = readFileSync(process.argv[2], 'utf8');
const covered = new Set([...report.matchAll(/^SF:(.+)$/gm)].map(match => resolve(match[1])));
const missing = sourceFiles('src/js').filter(path => !covered.has(path));
if (missing.length) {
  console.error(`Production modules missing from coverage:\n${missing.join('\n')}`);
  process.exitCode = 1;
} else {
  console.log(`Coverage inventory verified: all ${sourceFiles('src/js').length} production modules included.`);
}
