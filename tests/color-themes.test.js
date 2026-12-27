import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  THEMES, THEME_MAP, COLOR_MODES, ZEBRA_COLORS,
  DEFAULT_COLOR_CONFIG, getThemeColors, getAmbientThemeColors,
} from '../src/js/core/color-themes.js';

describe('THEMES', () => {
  it('has 18 built-in themes', () => {
    assert.equal(THEMES.length, 18);
  });

  it('each theme has a name and exactly 8 colors', () => {
    for (const t of THEMES) {
      assert.equal(typeof t.name, 'string');
      assert.equal(t.colors.length, 8, `${t.name} should have 8 colors`);
    }
  });

  it('all colors are valid hex strings', () => {
    const hexRe = /^#[0-9A-Fa-f]{6}$/;
    for (const t of THEMES) {
      for (const c of t.colors) {
        assert.ok(hexRe.test(c), `${t.name}: ${c} is not valid hex`);
      }
    }
  });

  it('each theme name is unique', () => {
    const names = THEMES.map(t => t.name);
    assert.equal(new Set(names).size, names.length);
  });
});

describe('THEME_MAP', () => {
  it('maps every theme name to its theme object', () => {
    for (const t of THEMES) {
      assert.strictEqual(THEME_MAP[t.name], t);
    }
  });
});

describe('COLOR_MODES', () => {
  it('has exactly 7 modes', () => {
    assert.equal(COLOR_MODES.length, 7);
  });

  it('includes all expected modes', () => {
    const expected = ['sibling', 'cousins', 'cycle', 'alternating', 'zebra', 'manual', 'none'];
    assert.deepEqual(COLOR_MODES, expected);
  });
});

describe('ZEBRA_COLORS', () => {
  it('has dark and light variants with 2 colors each', () => {
    assert.equal(ZEBRA_COLORS.dark.length, 2);
    assert.equal(ZEBRA_COLORS.light.length, 2);
  });

  it('all zebra colors are valid hex', () => {
    const hexRe = /^#[0-9A-Fa-f]{6}$/;
    for (const c of [...ZEBRA_COLORS.dark, ...ZEBRA_COLORS.light]) {
      assert.ok(hexRe.test(c), `${c} is not valid hex`);
    }
  });
});

describe('DEFAULT_COLOR_CONFIG', () => {
  it('defaults to sibling mode with Neon theme', () => {
    assert.equal(DEFAULT_COLOR_CONFIG.mode, 'sibling');
    assert.equal(DEFAULT_COLOR_CONFIG.theme, 'Neon');
  });

  it('has two altColors', () => {
    assert.equal(DEFAULT_COLOR_CONFIG.altColors.length, 2);
  });
});

describe('getThemeColors', () => {
  it('returns colors for a known theme', () => {
    const colors = getThemeColors('Neon');
    assert.equal(colors.length, 8);
    assert.equal(colors[0], '#22D3EE');
  });

  it('falls back to Pastel for unknown theme names', () => {
    const colors = getThemeColors('DoesNotExist');
    assert.deepEqual(colors, THEMES[0].colors);
  });

  it('returns the Pastel theme colors for "Pastel"', () => {
    assert.deepEqual(getThemeColors('Pastel'), THEMES[0].colors);
  });
});

describe('getAmbientThemeColors', () => {
  it('preserves the representative accent colors for every theme', () => {
    const expected = {
      'Pastel': ['#7DD3FC', '#FCA5A5', '#BEF264'],
      'Excel': ['#E2F0D9', '#C6E0B4', '#A9D18E'],
      'Moody': ['#7C3AED', '#A78BFA', '#6B7280'],
      'Neon': ['#22D3EE', '#F472B6', '#A3E635'],
      'Mid-Mod': ['#D97706', '#0891B2', '#B91C1C'],
      'Terminal': ['#4ADE80', '#22D3EE', '#FACC15'],
      'Rainbow': ['#EF4444', '#22C55E', '#3B82F6'],
      'Forest': ['#166534', '#4D7C0F', '#A16207'],
      'Ocean': ['#0EA5E9', '#14B8A6', '#0284C7'],
      'Mountain': ['#78716C', '#A8A29E', '#6B7280'],
      'Desert': ['#F59E0B', '#DC2626', '#EA580C'],
      'Polar': ['#BAE6FD', '#CFFAFE', '#DBEAFE'],
      'Canada': ['#EF4444', '#FCA5A5', '#DC2626'],
      'USA': ['#3B82F6', '#EF4444', '#60A5FA'],
      'Nigeria': ['#059669', '#6EE7B7', '#34D399'],
      'Cuba': ['#2563EB', '#EF4444', '#3B82F6'],
      'India': ['#F97316', '#059669', '#2563EB'],
      'South Korea': ['#DC2626', '#2563EB', '#6B7280'],
    };
    for (const theme of THEMES) {
      assert.deepEqual(getAmbientThemeColors(theme.name), expected[theme.name]);
    }
  });

  it('falls back to Pastel for an unknown theme', () => {
    assert.deepEqual(getAmbientThemeColors('Unknown'), getAmbientThemeColors('Pastel'));
  });
});

// Excel's restrained fills keep subnet text readable while existing color modes retain ownership.
it('provides an Excel palette of neutral and pale-green fills',()=>{
 const colors=getThemeColors('Excel');
 assert.equal(THEME_MAP.Excel?.name,'Excel');
 assert.deepEqual(colors,['#FFFFFF','#E2F0D9','#F2F2F2','#D9EAD3','#E7E6E6','#C6E0B4','#F5F8F4','#A9D18E']);
 assert.deepEqual(getAmbientThemeColors('Excel'),['#E2F0D9','#C6E0B4','#A9D18E']);
});

describe('theme lookups ignore inherited object keys (audit regression)', () => {
  // The theme name on guide pages comes straight from localStorage, so a
  // name like "constructor" must fall back exactly as an unknown name does.
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    it(`falls back to the default palette for "${name}"`, () => {
      assert.deepEqual(getThemeColors(name), THEMES[0].colors);
      assert.deepEqual(getAmbientThemeColors(name), getAmbientThemeColors(THEMES[0].name));
    });
  }
});
