// Guard: safety — one press in Chrome has one name (extension/person-press.js): without it the page's refusal would settle only half of a press, or another one.
import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.chrome ||= { storage: { session: {}, local: {} }, runtime: {}, tabs: {} };
const { firstPress } = await import('../../extension/person-press.js');

test('the click and the submit event of one press carry one name; a later press, or another tab, has its own', () => {
  assert.deepEqual([firstPress(1, 1000), firstPress(1, 1040), firstPress(2, 1050), firstPress(1, 2500)], [1000, 1000, 1050, 2500]);
});
