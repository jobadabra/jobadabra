// A proposed answer the person confirms with "Use" (no typing) is learned like one they typed (owner, 18 Dec 2026, via coordinator 27: "the ask-once half": a fact the profile
// lacks is asked once, saved, and reused). Before, "Use" only filled the field: the extension's own write is not a trusted edit, so the in-page learner (extension/panel-learn.js)
// skipped it and the next form asked again. The Remember default is the same as for typed answers: a question of one employer is kept for that job only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import path from 'node:path';
import {registerSessionHandlers} from '../../../lib/session-handlers.js';
import * as terminals from '../../../lib/terminals.js';

const here = path.resolve(import.meta.dirname, '../../..');
function rig(defaults = {}) {
  const handlers = new Map(), filled = [], saved = [];
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, appLog() {}, here, getWindow: () => null, nativeImage: {createFromPath: () => ({})}, extensionGate: () => null, DEMO: false,
    storage: {settings: () => ({}), saveSettings() {}}, dialog: {}, server: {}, claudeConsent: async () => true, apply: {}, pipeline: {},
    review: {queueFill: (...args) => filled.push(args), queueClose() {}, forget() {}, allStates: () => []},
    learnUse: {remember: async labels => Object.fromEntries(labels.map(label => [label, defaults[label] ?? true])), save: async payload => { saved.push(payload); return {ok: true}; }}});
  terminals.startForm({id: 'u1', url: 'https://jobs.example.test/apply/1', company: 'Northwind'});
  return {use: (label, value) => handlers.get('sessionFillField')({}, 'u1', label, value), filled, saved};
}

test('the owner\'s case: a start date confirmed with Use is filled and kept for the next form', async () => {
  const r = rig();
  assert.deepEqual(await r.use('Your earliest start date', '2027-02-01'), {ok: true});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(r.filled, [['u1', 'Your earliest start date', '2027-02-01']]);
  assert.deepEqual(r.saved.map(each => [each.job, each.items]), [['https://jobs.example.test/apply/1', [{label: 'Your earliest start date', value: '2027-02-01', kind: 'text', remember: true}]]]);
});

test('a question of one employer is kept for that job only, as a typed answer would be', async () => {
  const r = rig({'Why Northwind?': false});
  await r.use('Why Northwind?', 'Its payments team');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(r.saved[0].items[0].remember, false);
});

test('positive control: an empty answer is refused and nothing is kept', async () => {
  const r = rig();
  assert.equal((await r.use('Your earliest start date', '  ')).ok, false);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([r.filled, r.saved], [[], []]);
});
