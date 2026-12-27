import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readPreference, writePreference } from '../src/js/ui/preferences.js';

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

// Restore the real global after each failure-path fixture so tests stay isolated.
afterEach(() => {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else delete globalThis.localStorage;
});

// Simulate browser privacy modes where even obtaining localStorage can throw.
function blockedStorage() {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new DOMException('blocked', 'SecurityError'); },
  });
}

describe('browser preferences', () => {
  it('round-trips string preferences when storage works', () => {
    const values = new Map();
    globalThis.localStorage = {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
    };

    assert.equal(readPreference('theme'), null);
    assert.equal(writePreference('theme', 'dark'), true);
    assert.equal(readPreference('theme'), 'dark');
  });

  it('returns safe results when the storage property getter throws', () => {
    blockedStorage();

    assert.equal(readPreference('theme'), null);
    assert.equal(writePreference('theme', 'dark'), false);
  });

  it('returns safe results when getItem or setItem throws', () => {
    globalThis.localStorage = {
      getItem() { throw new DOMException('blocked', 'SecurityError'); },
      setItem() { throw new DOMException('full', 'QuotaExceededError'); },
    };

    assert.equal(readPreference('theme'), null);
    assert.equal(writePreference('theme', 'dark'), false);
  });
});
