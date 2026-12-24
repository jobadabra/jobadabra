// A list the fill opened never stays over the form: closed by the page's own way, else by real presses, each checked; a site where nothing closes it is not read that way again.
// Guard: data — a required question under such a list stayed empty in 12 of 63 fills (24 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {closeLeftOpen, mayReadLists, noteNotClosed} from '../../../../extension/left-open.js';

const at = {label: 'Country', closed: false, x: 40, y: 90};
const run = async looks => { const presses = []; return {was: await closeLeftOpen(async () => looks.shift() ?? null, async (x, y) => { presses.push([x, y]); }), presses}; };

test('nothing open: nothing pressed; the cursor was enough: no press either', async () => {
  assert.deepEqual(await run([null]), {was: null, presses: []});
  assert.deepEqual(await run([{label: 'Country', closed: true}]), {was: {field: 'Country', how: 'cursor'}, presses: []});
});

test('a real press on its own box, then one beside the form, each checked; neither: said so', async () => {
  assert.deepEqual(await run([at, null]), {was: {field: 'Country', how: 'press'}, presses: [[40, 90]]});
  assert.deepEqual(await run([at, at, {...at, closed: true}]), {was: {field: 'Country', how: 'press beside'}, presses: [[40, 90], [5, 5]]});
  assert.equal((await run([at, at, at])).was.how, 'not closed');
});

test('a site whose list could not be closed is not read that way again; another site is', async () => {
  const kept = {}, storage = {get: async key => ({[key]: kept[key]}), set: async values => { Object.assign(kept, values); }}, url = 'https://jobs.example.test/apply/1';
  assert.equal(await mayReadLists(storage, url), true);
  await noteNotClosed(storage, url); await noteNotClosed(storage, url);
  assert.deepEqual([await mayReadLists(storage, 'https://jobs.example.test/apply/2'), await mayReadLists(storage, 'https://other.example.test/'), kept.listsNotClosed.length], [false, true, 1]);
});
