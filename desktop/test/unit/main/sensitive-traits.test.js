// The sensitive details the owner listed (31 Dec 2026): an answer judged before that list stays off our servers until it is judged again, and the replayed cases hold each detail.
// Guard: privacy — without it an answer about religion, politics or a union could be sent to the store as ordinary.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {aboutFor} from '../../../lib/cv.js';
import {cached, ensure, recheckSensitive} from '../../../lib/question-verdicts.js';
import {createStorage} from '../../../lib/storage.js';
import * as store from '../../../lib/store/index.js';
import {keyOf} from '../../../renderer/question-filter.js';

/** An AI that answers every label it is asked with `flags`, and keeps what it was asked. */
const ai = (flags, asked = []) => ({client: {engine: 'api', messages: {create: async request => {
  asked.push(request);
  const labels = JSON.parse(request.messages[0].content.match(/<questions>\s*([\s\S]*?)\s*<\/questions>/)[1]);
  return {content: [{type: 'text', text: JSON.stringify({verdicts: labels.map(label => ({label, verdict: 'reusable', covered_by: '', value: '', topic: '', fact: '', asks: '', country: '', person_only: false, market_pay: false, ordinary_consent: false, ...flags(label)}))})}], usage: {input_tokens: 1, output_tokens: 1}, stop_reason: 'end_turn'};
}}}});

async function person(t, verdicts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sensitive-traits-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const storage = createStorage(dir, {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false, questionVerdicts: verdicts,
    questionFormats: {[keyOf('Notice period')]: {kind: 'text'}, [keyOf('Union member')]: {kind: 'text'}}});
  await store.openStore(storage).page('answers').write('## Learned from forms\n| Question | Answer |\n|---|---|\n| Notice period | notice-marker |\n| Union member | union-marker |\n');
  return storage;
}
/** A verdict as it was kept before the categories were named: judged, "not sensitive", no stamp. */
const old = question => ({question, reuse: 'reusable', v: 9, sensitive: false, asked: 3});
const before = () => ({[keyOf('Notice period')]: old('Notice period'), [keyOf('Union member')]: old('Union member')});
const forStore = async storage => JSON.stringify((await aboutFor(storage, 'cv_tailor', {forStore: true})).parts.learned);
const onThisComputer = async storage => JSON.stringify((await aboutFor(storage, 'cv_tailor')).parts.learned);

// The instruction does not name each detail (lib/question-reuse.js says why), so the case set holds one of each: a change to the instruction is replayed against them.
test('the replayed cases hold a sensitive question for every listed detail', () => {
  const cases = JSON.parse(fs.readFileSync(new URL('../../fixtures/question-reuse-cases.json', import.meta.url), 'utf8')).cases;
  const labels = cases.filter(each => each.sensitive === true).map(each => each.label).join(' | ');
  for (const words of ['health|disabil|pregnan', 'ethnic|race|eeo', 'religion|konfession', 'philosophical', 'lgbtq|sexual orientation', 'sex life', 'politic', 'union|syndicat', 'criminal|convict', 'genetic', 'biometric'])
    assert.match(labels, new RegExp(words, 'i'), words);
});

// The instruction is pinned to the wording that was measured (31 Dec 2026, two replays of the cases above on Haiku: every listed detail flagged, 0 of 18 missed; naming them in
// the instruction judged worse). A change to it turns this red: replay the cases before and after, then pin the new fingerprint with the numbers.
const MEASURED = 'dbdc538d181e2d28';
const fingerprint = line => crypto.createHash('sha256').update(`${line}\n`).digest('hex').slice(0, 16);
test('the instruction that marks a question sensitive is the measured one', async t => {
  const asked = [], storage = await person(t, {});
  await ensure(storage, ['Union member'], {ai: ai(() => ({sensitive: true}), asked)});
  const line = asked[0].system.split('\n').find(each => each.startsWith('And sensitive: true'));
  assert.equal(fingerprint(line), MEASURED, 'the wording changed: replay test/fixtures/question-reuse-cases.json before shipping it');
});

test('an answer judged before stays off the servers, and on this computer as it was', async t => {
  const storage = await person(t, before());
  assert.doesNotMatch(await forStore(storage), /notice-marker|union-marker/);
  assert.match(await onThisComputer(storage), /notice-marker/);
});

test('the recheck lets an ordinary answer go, keeps a sensitive one, and changes nothing else', async t => {
  const storage = await person(t, before());
  assert.deepEqual(await recheckSensitive(storage, {ai: ai(label => ({sensitive: label === 'Union member', verdict: 'one_job'}))}), {checked: 2, left: 0});
  const sent = await forStore(storage);
  assert.match(sent, /notice-marker/);
  assert.doesNotMatch(sent, /union-marker/);
  const kept = cached(storage)[keyOf('Union member')];
  assert.deepEqual([kept.sensitive, kept.reuse, kept.v, kept.asked], [true, 'reusable', 9, 3], 'only the sensitive flag and its stamp changed');
  const asked = [];
  assert.deepEqual(await recheckSensitive(storage, {ai: ai(() => ({sensitive: false}), asked)}), {checked: 0, left: 0});
  assert.equal(asked.length, 0, 'once');
});

test('a recheck the AI could not do leaves the answers off the servers', async t => {
  const storage = await person(t, before());
  const broken = {client: {engine: 'api', messages: {create: async () => { throw new Error('busy'); }}}};
  assert.deepEqual(await recheckSensitive(storage, {ai: broken}), {checked: 0, left: 2});
  assert.doesNotMatch(await forStore(storage), /notice-marker|union-marker/);
});

test('a stored verdict is not asked again just because the instruction changed, and a new one carries the stamp', async t => {
  const storage = await person(t, before()), asked = [];
  await ensure(storage, ['Notice period'], {ai: ai(() => ({sensitive: false}), asked)});
  assert.equal(asked.length, 0);
  await ensure(storage, ['A new question'], {ai: ai(() => ({sensitive: false}), asked)});
  assert.equal(cached(storage)[keyOf('A new question')].sensitiveRule, 2);
});
