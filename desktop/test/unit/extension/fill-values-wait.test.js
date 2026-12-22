// Guard: safety — reading what a filled page holds never holds a fill's report back: a page that does not answer gives no values after the limit (extension/fill-tab-finish.js heldValues).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {heldValues} from '../../../../extension/fill-tab-finish.js';

test('an answer is passed on; a hung or failed read gives none', async () => {
  assert.deepEqual(await heldValues(Promise.resolve([{label: 'City', value: 'Geneva'}])), [{label: 'City', value: 'Geneva'}]);
  assert.deepEqual(await heldValues(Promise.reject(new Error('the tab closed'))), []);
  assert.deepEqual(await heldValues(new Promise(() => {}), 1), []);
});
