// Guard: data — the extension's fill switches come from the app (Settings → Apply → Filling; owner, 8 Dec 2026), with a Chrome fallback until the app accepts the handoff.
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

test('an unavailable settings endpoint preserves legacy preferences for this fill and the next migration', async () => {
  const storage = store({acceptConsents: false, clickDropdowns: false, testMode: 'invalid', token: 'fake'});
  for (const ask of [async () => { throw new Error('closed'); }, async () => ({ok: false})]) {
    const legacy = await readFillSettings({storage, ask});
    const resolved = withValues({workerUrl: 'x', checkEligibility: false}, legacy);
    assert.deepEqual(resolved, {checkEligibility: false, clickDropdowns: false, acceptConsents: false, testMode: false, workerUrl: 'x'});
    assert.equal(fill.mayAcceptConsents(resolved, {acceptConsents: true}), false, 'an older contact reply cannot override the saved opt-out');
    assert.deepEqual(storage.data, {acceptConsents: false, clickDropdowns: false, testMode: 'invalid', token: 'fake'});
  }
  const accepted = await readFillSettings({storage, ask: async () => ({ok: true, acceptConsents: true, clickDropdowns: true})});
  assert.equal(withValues({}, accepted).acceptConsents, true, 'once the app answers, its saved values take over');
  assert.deepEqual(storage.data, {token: 'fake'});
});

test('no app answer and no legacy preferences use the fill defaults', async () => {
  const none = await readFillSettings({storage: store({}), ask: async () => null});
  assert.equal(none, null);
  assert.deepEqual(withValues({workerUrl: 'x'}, none), {checkEligibility: true, clickDropdowns: true, acceptConsents: true, testMode: false, workerUrl: 'x'});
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

// Why (22 Dec 2026, owner, AskUserQuestion "Should Accept consents also apply to reopened forms? Boxes you changed by hand stay yours either way.": "Yes, reopened too (Recommended)"): the setting is a standing yes after a restart or an update.
test('an update-resumed fill follows the Accept consents setting; an opt-out still wins', () => {
  const saved = {acceptConsents: true};
  assert.equal(fill.mayAcceptConsents({...saved, resumed: true}, saved), true);
  assert.equal(fill.mayAcceptConsents({acceptConsents: false, resumed: true}, saved), false);
  assert.equal(fill.mayAcceptConsents({...saved, resumed: true}, {acceptConsents: false}), false);
  assert.equal(fill.mayAcceptConsents(saved, saved), true);
  for (const missing of [undefined, {}, {acceptConsents: null}]) assert.equal(fill.mayAcceptConsents(saved, missing), false, 'a missing value means the person decides');
});
