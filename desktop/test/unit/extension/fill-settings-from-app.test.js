// Guard: data — the extension's fill switches come from the app (Settings → Apply → Filling; owner, 8 Dec 2026), never from chrome.storage; a person's old values move once.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import * as fill from '../../../../extension/fill-settings.js';
const {readFillSettings, withValues, OLD_KEYS} = fill;

const source = name => readFileSync(new URL(`../../../../extension/${name}`, import.meta.url), 'utf8');
const store = initial => {
  const data = {...initial};
  return {data, get: async keys => Object.fromEntries(keys.filter(key => key in data).map(key => [key, data[key]])), remove: async keys => { for (const key of keys) delete data[key]; }};
};

test('the app answers the four values; the old Chrome values ride along once and are removed after the app took them', async () => {
  const storage = store({checkEligibility: false, testMode: true, token: 'fake'}), asked = [];
  const ask = async (path, init) => { asked.push([path, JSON.parse(init.body)]); return {ok: true, checkEligibility: false, clickDropdowns: true, acceptConsents: false, testMode: false}; };
  assert.deepEqual(await readFillSettings({storage, ask}), {checkEligibility: false, clickDropdowns: true, acceptConsents: false, testMode: false});
  assert.deepEqual(asked, [['/extension/fill-settings', {carry: {checkEligibility: false, testMode: true}}]]);
  assert.deepEqual(storage.data, {token: 'fake'}, 'only the moved keys are removed');
  await readFillSettings({storage, ask});
  assert.deepEqual(asked[1], ['/extension/fill-settings', {}], 'nothing left to carry');
});

test('no answer from the app: nothing is removed, and the fill uses the defaults (a Chrome value is never read in its place)', async () => {
  const storage = store({clickDropdowns: false});
  const none = await readFillSettings({storage, ask: async () => { throw new Error('closed'); }});
  assert.equal(none, null);
  assert.deepEqual(storage.data, {clickDropdowns: false}, 'kept for the next answer');
  assert.deepEqual(withValues({workerUrl: 'x'}, none), {checkEligibility: true, clickDropdowns: true, acceptConsents: true, testMode: false, workerUrl: 'x'});
  assert.equal(withValues({clickDropdowns: false}, {clickDropdowns: true}).clickDropdowns, true, 'the app wins over a passed value');
});

test('the filling code gets each value from the app: settings() carries none of them and every fill path starts from withFillSettings', () => {
  const flow = source('flow.js');
  const start = flow.indexOf('export async function settings()'), settingsBody = flow.slice(start, flow.indexOf('\n}\n', start));
  for (const key of OLD_KEYS) assert.doesNotMatch(settingsBody, new RegExp(key), `settings() reads ${key} from chrome.storage`);
  for (const head of ['export async function fillTab(tab, connection', 'export async function planAnswers(tab, connection', 'export async function askEarly(tab, connection']) {
    const body = flow.slice(flow.indexOf(head), flow.indexOf('\n}\n', flow.indexOf(head)));
    assert.match(body, /const config = await withFillSettings\(connection, tab\.id\)/, head);
  }
  // The one-field writer moved from fill-flow.js into fill-one.js (#4935: a held page's answer uses it too); fill-flow.js calls it, and it still reads the menus setting from the app.
  assert.match(source('fill-flow.js'), /fillOne\(/);
  assert.match(source('fill-one.js'), /\(await withFillSettings\(await settings\(\), tabId\)\)\.clickDropdowns/);
  // No extension file reads one of the four from chrome.storage but the one that hands them over.
  const files = ['flow.js', 'fill-flow.js', 'fill-one.js', 'fill-tab-inputs.js', 'fill-tab-finish.js', 'background.js', 'popup.js', 'options.js', 'background-apply.js'];
  for (const file of files) for (const key of OLD_KEYS) assert.doesNotMatch(source(file), new RegExp(`storage\\.local\\.get\\([^)]*${key}`), `${file} reads ${key} from chrome.storage`);
});

test('an update-resumed fill cannot agree to consent even if both settings allow it', () => {
  const saved = {acceptConsents: true};
  assert.equal(fill.mayAcceptConsents({...saved, resumed: true}, saved), false);
  assert.equal(fill.mayAcceptConsents(saved, saved), true);
});
