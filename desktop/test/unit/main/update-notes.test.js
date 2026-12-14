// The headlines in the pop-up before an update (lib/update-notes.js): the offered version's own, at most five, and never an error in the update's way.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MOST, headlines, updateNotes} from '../../../lib/update-notes.js';

const item = lead => ({lead, text: `${lead} text.`});
const LIST = [{version: '0.9.58', top: [item('One'), item('Two')], groups: [{kind: 'fixes', items: [item('Fix')]}, {kind: 'features', items: [item('one'), item('Three')]}, {kind: 'improvements', items: [item('Four'), item('Five')]}]},
  {version: '0.9.57', top: [item('Old')], groups: []}];
const site = (body, ok = true) => async () => ({ok, json: async () => body});

test('the top changes first, then new things, improvements and fixes, each once, five at most', () => {
  assert.deepEqual(headlines(LIST, '0.9.58').map(each => each.lead), ['One', 'Two', 'Three', 'Four', 'Five']);
  assert.equal(MOST, 5);
  assert.deepEqual(headlines(LIST, '0.9.57'), [item('Old')]);
});

test('an unknown version or an odd shape is no headlines', () => {
  for (const list of [LIST, null, {}, [null], [{version: '0.9.60', top: 'x', groups: [{kind: 'features', items: 3}, null]}], [{version: '0.9.60', top: [{lead: 4}, null]}]]) assert.deepEqual(headlines(list, '0.9.60'), []);
});

test('offline, refused, not JSON or too slow: no headlines and no error', async () => {
  const never = (_, {signal}) => new Promise((resolve, reject) => { const alive = setInterval(() => {}, 1000); signal.addEventListener('abort', () => { clearInterval(alive); reject(signal.reason); }); });
  const ask = (fetcher, wait) => updateNotes('0.9.58', {fetcher, env: {}, ...(wait ? {wait} : {})});
  assert.equal((await ask(site(LIST))).length, 5);
  assert.deepEqual(await ask(async () => { throw new Error('offline'); }), []);
  assert.deepEqual(await ask(site(LIST, false)), []);
  assert.deepEqual(await ask(async () => ({ok: true, json: async () => { throw new SyntaxError('x'); }})), []);
  assert.deepEqual(await ask(never, 5), []);
});

test('a test run never asks the real site', async () => {
  const asked = [], fetcher = async url => { asked.push(url); return {ok: true, json: async () => LIST}; };
  assert.deepEqual(await updateNotes('0.9.58', {fetcher, env: {JOBADABRA_E2E: '1'}}), []);
  await updateNotes('0.9.58', {fetcher, env: {JOBADABRA_E2E: '1', JOBADABRA_E2E_UPDATES_URL: 'http://127.0.0.1:9'}});
  assert.deepEqual(asked, ['http://127.0.0.1:9/changelog.json']);
});
