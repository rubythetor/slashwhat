import { test } from 'node:test';
import assert from 'node:assert/strict';
import { popupPlacement, positionPopup } from '../src/js/ui/popup-position.js';
import { fakeDocument } from './helpers/fake-dom.js';

// Negative anchors and oversize menus must never hide their heading or action row.
test('clamps tall and edge-positioned menus within short desktop viewports', () => {
  for (const viewport of [{ width: 1180, height: 757 }, { width: 1280, height: 650 }, { width: 1024, height: 400 }]) {
    for (const anchor of [
      { left: 935, top: 425, bottom: 445 },
      { left: viewport.width - 10, top: viewport.height - 40, bottom: viewport.height - 10 },
      { left: -30, top: -10, bottom: 15 },
    ]) {
      const size = { width: 230, height: 519 };
      const result = popupPlacement(anchor, size, viewport);
      assert.ok(result.top >= 8);
      assert.ok(result.left >= 8);
      assert.ok(result.top + Math.min(size.height, result.maxHeight) <= viewport.height - 8);
      assert.ok(result.left + Math.min(size.width, result.maxWidth) <= viewport.width - 8);
    }
  }
});

test('uses below or above placement when it fits without obscuring the trigger', () => {
  const viewport = { width: 1180, height: 757 };
  const size = { width: 200, height: 100 };
  assert.equal(popupPlacement({ left: 100, top: 10, bottom: 30 }, size, viewport).top, 34);
  assert.equal(popupPlacement({ left: 100, top: 600, bottom: 620 }, size, { ...viewport, height: 650 }).top, 496);
});

test('resize events whose target is Window safely reposition the popup', () => {
  const previous = { document: globalThis.document, window: globalThis.window };
  globalThis.document = fakeDocument();
  const events = new Map();
  const window = globalThis.window = { innerWidth: 1280, innerHeight: 800,
    addEventListener(type, fn) { events.set(type, fn); }, removeEventListener(type) { events.delete(type); } };
  const popup = document.createElement('div');
  popup.getBoundingClientRect = () => ({ width: 218, height: 124 });
  popup.contains = target => { if (!target?.nodeType) throw TypeError('Not a Node'); return false; };
  const anchor = { getBoundingClientRect: () => ({ left: 720, top: 610, bottom: 630 }) };
  try {
    const release = positionPopup(popup, anchor);
    window.innerHeight = 650;
    events.get('resize')({ target: window });
    assert.ok(parseFloat(popup.style.top) + 124 <= 642);
    release(); assert.equal(events.size, 0);
  } finally { Object.assign(globalThis, previous); }
});
