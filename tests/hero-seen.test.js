import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasSeenHero, markHeroSeen, shouldRenderEmptyHero } from '../src/js/views/hero-seen.js';

function createStorage() {
  const values = new Map();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

describe('hasSeenHero', () => {
  it('survives a throwing browser storage getter', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
    try {
      assert.equal(hasSeenHero(), false);
      assert.doesNotThrow(() => markHeroSeen());
      assert.equal(shouldRenderEmptyHero([], { dismissed: false }), true);
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
      else delete globalThis.localStorage;
    }
  });
  it('returns false when the flag is missing', () => {
    assert.equal(hasSeenHero(createStorage()), false);
  });

  it('returns true only when the flag is true', () => {
    const storage = createStorage();
    storage.setItem('slashwhat-hero-seen', 'true');
    assert.equal(hasSeenHero(storage), true);
  });

  it('falls back to unseen when storage throws', () => {
    const storage = { getItem: () => { throw new Error('blocked'); } };
    assert.equal(hasSeenHero(storage), false);
  });
});

describe('markHeroSeen', () => {
  it('persists the hero seen flag', () => {
    const storage = createStorage();
    markHeroSeen(storage);
    assert.equal(storage.values.get('slashwhat-hero-seen'), 'true');
  });

  it('does not throw when storage rejects writes', () => {
    const storage = { setItem: () => { throw new Error('blocked'); } };
    assert.doesNotThrow(() => markHeroSeen(storage));
  });
});

describe('shouldRenderEmptyHero', () => {
  it('renders for the first empty visit', () => {
    assert.equal(shouldRenderEmptyHero([], { dismissed: false }, createStorage()), true);
  });

  it('skips when the persistent flag is set', () => {
    const storage = createStorage();
    markHeroSeen(storage);
    assert.equal(shouldRenderEmptyHero([], { dismissed: false }, storage), false);
  });

  it('skips when entries exist', () => {
    assert.equal(shouldRenderEmptyHero([{}], { dismissed: false }, createStorage()), false);
  });

  it('skips after current-session dismissal', () => {
    assert.equal(shouldRenderEmptyHero([], { dismissed: true }, createStorage()), false);
  });
});
