// Pop-ups sit beside an open side panel, never over its ×; with no room beside it they wait (renderer/toast-place.js, owner 15 Dec 2026: "A: beside the panel").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EDGE, WIDTH, toastPlace} from '../../../renderer/toast-place.js';

test('no panel open: top right, as before', () => {
  assert.deepEqual(toastPlace(null, 1280), {right: EDGE, waiting: false});
});

test('"Questions to review" open at 1280 and 1024 px: the toasts end left of the panel, clear of its ×', () => {
  for (const [width, panelLeft] of [[1280, 740], [1024, 484]]) {
    const {right, waiting} = toastPlace(panelLeft, width);
    assert.equal(waiting, false);
    assert.ok(width - right <= panelLeft - EDGE, `${width}: their right edge ${width - right} reaches the panel at ${panelLeft}`);
    assert.ok(width - right - WIDTH >= EDGE, `${width}: they run off the window's left edge`);
  }
});

test('a panel that leaves no room for a toast: they wait until it closes', () => {
  assert.equal(toastPlace(180, 1024).waiting, true);
  assert.equal(toastPlace(0, 1024).waiting, true);
});
