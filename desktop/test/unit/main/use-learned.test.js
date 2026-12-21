// A proposed answer the person confirms with "Use" (no typing) is learned like one they typed (owner, 18 Dec 2026, via coordinator 27: "the ask-once half": a fact the profile
// lacks is asked once, saved, and reused). Before, "Use" only filled the field: the extension's own write is not a trusted edit, so the in-page learner (extension/panel-learn.js)
// skipped it and the next form asked again. The Remember default is the same as for typed answers: a question of one employer is kept for that job only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import path from 'node:path';
import {registerSessionHandlers} from '../../../lib/session-handlers.js';
import {rememberDefaults} from '../../../lib/learned.js';
import {keyOf} from '../../../renderer/question-filter.js';
import * as terminals from '../../../lib/terminals.js';

const here = path.resolve(import.meta.dirname, '../../..');
// As lib/learned.js rememberDefaults keys its reply: by the cleaned label (a trailing star, colons and quotes gone).
const cleaned = label => String(label).replace(/\s*\*+\s*$/, '').replace(/[:"\n]+/g, ' ').replace(/\s+/g, ' ').trim();
function rig(defaults = {}, {accepted = Promise.resolve('filled'), verdicts} = {}) {
  const handlers = new Map(), filled = [], saved = [], asked = [];
  const storage = {settings: () => ({questionVerdicts: verdicts}), saveSettings() {}};
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, appLog() {}, here, getWindow: () => null, nativeImage: {createFromPath: () => ({})}, extensionGate: () => null, DEMO: false,
    storage, dialog: {}, server: {}, claudeConsent: async () => true, apply: {}, pipeline: {},
    review: {fullLabel: (_, label) => label, queueFill: (...args) => filled.push(args), waitForFill: (...args) => { filled.push(args); return accepted; }, queueClose() {}, forget() {}, allStates: () => []},
    learnUse: {remember: async (labels, about) => { asked.push(about);
      if (verdicts) return rememberDefaults(storage, labels, {...about, client: null});
      return Object.fromEntries(labels.map(label => [cleaned(label), defaults[cleaned(label)] ?? true])); },
      save: async payload => { saved.push(payload); return {ok: true, count: Number(payload.items[0].remember)}; }}});
  terminals.startForm({id: 'u1', url: 'https://jobs.example.test/apply/1', company: 'Northwind'});
  return {use: (label, value) => handlers.get('sessionFillField')({}, 'u1', label, value),
    queued: (label, value) => handlers.get('sessionRememberQueuedAnswer')({}, 'u1', label, value), filled, saved, asked};
}

test('the owner\'s case: a start date confirmed with Use is filled and kept for the next form', async () => {
  const r = rig();
  assert.deepEqual(await r.use('Your earliest start date', '2027-02-01'), {ok: true, remembered: true});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(r.filled, [['u1', 'Your earliest start date', '2027-02-01']]);
  assert.deepEqual(r.saved.map(each => [each.job, each.items]), [['https://jobs.example.test/apply/1', [{label: 'Your earliest start date', value: '2027-02-01', kind: 'text', remember: true}]]]);
});

test('a question of one employer is kept for that job only, as a typed answer would be, whatever marks its label carries', async () => {
  const r = rig({'Why Northwind?': false, 'Have you worked for Northwind before Details': false});
  await r.use('Why Northwind? *', 'Its payments team');
  await r.use('Have you worked for Northwind before: Details', 'Yes, 2019');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(r.saved.map(each => each.items[0].remember), [false, false], 'a star or a colon never turns a one-employer answer into a general one');
  assert.deepEqual(r.asked[0], {confirmedUse: true, company: 'Northwind', host: 'jobs.example.test'}, 'the verdict is asked with the job\'s company and site');
});

test('positive control: an empty answer is refused and nothing is kept', async () => {
  const r = rig();
  assert.equal((await r.use('Your earliest start date', '  ')).ok, false);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([r.filled, r.saved], [[], []]);
});

test('queue delivery cannot save an answer that the employer field rejects', async () => {
  let confirm;
  const r = rig({}, {accepted: new Promise(resolve => { confirm = resolve; })});
  const outcome = r.use('What are your salary expectations?', 'EUR 92000 per year');
  await new Promise(resolve => setImmediate(resolve));
  const before = [...r.saved];
  confirm('failed');
  assert.equal((await outcome).ok, false);
  assert.deepEqual([before, r.saved], [[], []]);
});

test('a manually queued answer is kept only when its scope allows reuse', async () => {
  const notice = 'Notice period', pay = 'Quel montant souhaitez-vous ?', employer = 'Why Northwind?';
  const r = rig({}, {accepted: Promise.resolve('unavailable'), verdicts: {
    [keyOf(notice)]: {reuse: 'reusable', topic: 'notice period', marketPay: false},
    [keyOf(pay)]: {reuse: 'reusable', topic: 'target amount', marketPay: true},
    [keyOf(employer)]: {reuse: 'one_job', topic: 'why us', marketPay: false},
  }});
  assert.deepEqual(await r.use(notice, '2 months'), {ok: false, unavailable: true});
  assert.deepEqual(r.saved, [], 'no manual queue action was taken');
  assert.deepEqual(await r.queued(notice, '2 months'), {ok: true, remembered: true});
  assert.deepEqual(await r.queued(pay, '92000 EUR'), {ok: true, remembered: false});
  assert.deepEqual(await r.queued(employer, 'The work is interesting'), {ok: true, remembered: false});
  assert.deepEqual(r.saved.flatMap(entry => entry.items).map(item => [item.label, item.remember]),
    [[notice, true], [pay, false], [employer, false]]);
});
