import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

// Read source contracts relative to this test so CI and local cwd differences
// cannot silently weaken asset-entrypoint coverage.
function readSource(path) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

function matches(html, pattern) {
  return [...html.matchAll(pattern)].map(match => match[1]);
}

describe('JavaScript page entrypoints', () => {
  it('uses one shared shell for guides and one extra About-only script', () => {
    const guidePages = ['docs.html', 'getting-started.html', 'strategy.html'];
    for (const page of guidePages) {
      const scripts = matches(readSource(`src/${page}`), /<script type="module" src="([^"]+)"/g);
      assert.deepEqual(scripts, ['js/page-shell.js']);
    }
    const aboutScripts = matches(readSource('src/about.html'), /<script type="module" src="([^"]+)"/g);
    assert.deepEqual(aboutScripts, ['js/page-shell.js', 'js/about.js']);
  });

  it('removes obsolete per-guide entries from the production build', () => {
    const build = readSource('ci/build-dist.sh');
    for (const obsolete of ['docs.js', 'getting-started.js', 'strategy.js']) {
      assert.equal(build.includes(obsolete), false);
    }
  });
});

describe('CSS page entrypoints', () => {
  it('loads shared and app styles on the calculator', () => {
    const styles = matches(readSource('src/index.html'), /<link rel="stylesheet" href="([^"]+)"/g);
    assert.deepEqual(styles, ['css/shared.css', 'css/app.css']);
  });

  it('loads shared and guide styles on every secondary page', () => {
    for (const page of ['about.html', 'docs.html', 'getting-started.html', 'strategy.html']) {
      const styles = matches(readSource(`src/${page}`), /<link rel="stylesheet" href="([^"]+)"/g);
      assert.deepEqual(styles, ['css/shared.css', 'css/guide.css']);
    }
  });
});

describe('Brand assets', () => {
  const pages = ['index.html', 'about.html', 'docs.html', 'getting-started.html', 'strategy.html'];

  it('uses themed logos with intrinsic dimensions on every page', () => {
    for (const page of pages) {
      const html = readSource(`src/${page}`);
      assert.match(
        html,
        /<img src="img\/logo-dark\.png"[^>]+width="823" height="199" data-theme-logo>/
      );
    }
  });

  it('publishes SVG, PNG, and Apple favicon references on every page', () => {
    const expected = [
      'assets/favicon-16.png',
      'assets/favicon-32.png',
      'assets/favicon-48.png',
      'assets/favicon-mark.svg',
      'assets/apple-touch-icon.png',
    ];
    for (const page of pages) {
      const icons = matches(
        readSource(`src/${page}`),
        /<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g
      );
      assert.deepEqual(icons, expected);
    }
  });

  it('keeps every referenced brand asset in deployable source', () => {
    for (const path of [
      'src/img/logo-dark.png',
      'src/img/logo-light.png',
      'src/assets/favicon-16.png',
      'src/assets/favicon-32.png',
      'src/assets/favicon-48.png',
      'src/assets/favicon-mark.svg',
      'src/assets/apple-touch-icon.png',
    ]) {
      assert.ok(statSync(new URL(`../${path}`, import.meta.url)).size > 0, path);
    }
  });
});

describe('Theme default', () => {
  const pages = ['index.html', 'about.html', 'docs.html', 'getting-started.html', 'strategy.html'];

  it('starts every page in light mode before JavaScript loads', () => {
    for (const page of pages) {
      assert.match(readSource(`src/${page}`), /<html lang="en" data-theme="light">/);
    }
  });

  it('uses light mode when no saved preference exists', () => {
    assert.match(readSource('src/js/ui/theme.js'), /const DEFAULT_THEME = 'light';/);
    assert.match(readSource('src/js/ui/theme.js'), /setTheme\(stored \|\| DEFAULT_THEME\);/);
  });
});
