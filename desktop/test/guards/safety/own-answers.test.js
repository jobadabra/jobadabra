// What the person answered on a form is known afterwards, whoever sent the form or nobody (lib/own-answers.js, lib/kept-forms.js handOwn). Real kept forms, real store, a made-up AI.
// Why (A334, owner, 24 Dec 2026: "I answered this questions so many times. Why this knowledge it's not being saved on my profile ?"): our own Send learned nothing, and the sent form was deleted with their answers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {countOpenAgain} from '../../../lib/answered-again.js';
import {history} from '../../../lib/fact-history.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {keptFormsFor} from '../../../lib/kept-forms.js';
import {judgeWaiting} from '../../../lib/learn-later.js';
import {createStorage} from '../../../lib/storage.js';
import {openStore} from '../../../lib/store/index.js';
import {list as waitingOf} from '../../../lib/waiting-answers.js';
import {keyOf} from '../../../renderer/question-filter.js';

const ASKED = 'Years of experience with Linux', JOB = 'https://jobs.example.test/1';
const fresh = () => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-own-')), {encrypt: v => v, decrypt: v => v}); s.saveSettings({store: 'sqlite', telemetry: false}); return s; };
const answers = async s => (await openStore(s).page('answers').outline()).map(block => block.text).join('\n');
const page = fields => ({url: `${JOB}/apply`, snapshot: {fields}});
const text = (label, value, id = 'q1') => ({id, label, value, type: 'text'});
// Our fill leaves the field empty; then the form is the person's and they answer it (the live view, or by hand in the held form).
function answered(s, fields = [text(ASKED, 'Ten')], {session = 's1', job = JOB} = {}) {
  const forms = keptFormsFor(s), empty = fields.map(each => ({...each, value: each.type === 'radio' ? false : '', shown: ''}));
  forms.save(session, job, page(empty)); forms.save(session, job, page(fields.map(each => ({ours: false, ...each}))), {byPerson: true});   // ours: no mark of our fill on it, as the page's reader says (ready-fill/live.mjs)
  return forms;
}
// The AI's word on each answer: a topic of its own under the question's words, unless `said` knows better.
const ai = (said = () => ({})) => ({messages: {create: async request => {
  const body = String(request.messages[0].content);
  if (!body.includes('<answers>\n')) return {content: [{type: 'text', text: '{}'}]};
  const list = JSON.parse(body.split('<answers>\n')[1].split('\n</answers>')[0]);
  return {content: [{type: 'text', text: JSON.stringify({verdicts: list.map(each => ({label: each.label, verdict: 'new', topic: '', question: each.label, answer: each.value, key: '', ...said(each)}))})}]};
}}});
const keeperOf = forms => createFormKeeper({kept: forms, page: async () => null, send: async () => {}});
const later = (t, ms) => { t.mock.timers.enable({apis: ['Date'], now: Date.UTC(2026, 11, 24, 12)}); return () => t.mock.timers.setTime(Date.now() + ms); };

test('typed on a form our Send sent: the copy goes, the answer is in the saved knowledge the next form reads', async () => {
  const s = fresh(), forms = answered(s);
  keeperOf(forms).settle('s1', {state: 'receipt_confirmed'});
  assert.equal(forms.read('s1'), null, 'the sent form is dropped as before');
  await judgeWaiting(s, {client: ai()});
  assert.match(await answers(s), /Years of experience with Linux: Ten/);
  assert.deepEqual(waitingOf(s), []);
});

test('never sent: a cancelled job, and a form left alone, teach the same; one touched a moment ago does not yet', async t => {
  const wait = later(t, 11 * 60 * 1000), cancelled = fresh(), left = fresh(), forms = answered(left);
  keeperOf(answered(cancelled)).settle('s1', {state: 'manual', manualOverride: true, reason: 'cancelled'});
  assert.equal(waitingOf(cancelled).length, 1);
  forms.handAll();
  assert.deepEqual(waitingOf(left), [], 'they may still be typing');
  wait(); forms.handAll();
  assert.deepEqual(waitingOf(left).map(each => [each.label, each.value]), [[ASKED, 'Ten']]);
  assert.ok(forms.read('s1'), 'the form itself stays');
});

test('each answer is handed over once; a changed one again', async t => {
  const wait = later(t, 11 * 60 * 1000), s = fresh(), forms = answered(s);
  wait(); forms.handAll(); await judgeWaiting(s, {client: ai()});
  forms.handAll(); forms.forget('s1');
  assert.deepEqual(waitingOf(s), []);
  const other = fresh(), again = answered(other);
  wait(); again.handAll(); await judgeWaiting(other, {client: ai()});
  again.save('s1', JOB, page([text(ASKED, 'Eleven')]), {byPerson: true}); again.forget('s1');
  assert.deepEqual(waitingOf(other).map(each => each.value), ['Eleven']);
});

test('a pick, a menu and a second step of the form count like a typed answer', () => {
  const s = fresh(), forms = answered(s, [{name: 'r', id: 'r1', label: 'Do you hold a driving licence?', value: true, shown: 'Yes', type: 'radio'}, {id: 'm', label: 'Preferred working language', value: 'en', shown: 'English', picked: true, type: 'select-one'}]);
  forms.save('s1', JOB, {...page([text('Favourite editor', '', 'q9')]), url: `${JOB}/apply/2`}, {byPerson: true}); forms.save('s1', JOB, {...page([text('Favourite editor', 'Vim', 'q9')]), url: `${JOB}/apply/2`}, {byPerson: true});
  forms.forget('s1');
  assert.deepEqual(waitingOf(s).map(each => `${each.label}: ${each.value}`).sort(), ['Do you hold a driving licence?: Yes', 'Favourite editor: Vim', 'Preferred working language: English']);
});

test('never ours, never "only this job", private, a permit or a code', () => {
  const s = fresh(), forms = keptFormsFor(s), entry = more => ({reuse: 'reusable', v: 9, sensitive: false, ...more});
  s.saveSettings({questionVerdicts: {[keyOf('Why us?')]: entry({onlyJob: true}), [keyOf('Gender')]: entry({sensitive: true}), [keyOf('May you work here?')]: entry({asks: 'work_right'}), [keyOf('I agree')]: entry({reuse: 'consent'})}});
  const all = ['Why us?', 'Gender', 'May you work here?', 'I agree', 'Verification code'].map((label, at) => text(label, 'x1', `q${at}`));
  answered(s, all); forms.forget('s1');
  forms.save('s2', `${JOB}2`, page([text(ASKED, 'Ten')])); forms.forget('s2');
  assert.deepEqual(waitingOf(s), []);
});

test('another answer than the saved one is shown beside it, never in its place; two forms that differ both reach the check', async () => {
  const s = fresh();
  await openStore(s).page('answers').write(`## Common questions\n- ${ASKED}: Five\n`);
  answered(s).forget('s1'); answered(s, [text(ASKED, 'Twelve')], {session: 's2', job: `${JOB}2`}).forget('s2');
  assert.deepEqual(waitingOf(s).map(each => each.value), ['Ten', 'Twelve']);
  await judgeWaiting(s, {client: ai(() => ({verdict: 'conflicts', topic: ASKED}))});
  const saved = await answers(s);
  assert.match(saved, /Linux: Five \(two answers: Twelve\)/, 'the confirmed one and the newest, for the person to pick');
  assert.deepEqual(history(s).map(each => each.value), ['Ten'], 'the one between them is kept');
});

test('a busy AI or a disk that cannot be written loses nothing', async t => {
  const s = fresh(), forms = answered(s);
  forms.forget('s1');
  await judgeWaiting(s, {client: {messages: {create: async () => { throw new Error('overloaded'); }}}}).catch(() => {});
  assert.equal(waitingOf(s).length, 1, 'asked again later');
  const broken = fresh(), kept = answered(broken), file = broken.path('waiting-answers.json');
  fs.mkdirSync(file);
  assert.doesNotThrow(() => keeperOf(kept).settle('s1', {state: 'receipt_confirmed'}));
  assert.ok(kept.read('s1'), 'the form stays while its answers have nowhere to go');
  fs.rmdirSync(file); kept.handAll();
  assert.equal(kept.read('s1'), null);
  assert.equal(waitingOf(broken).length, 1);
});

test('a question answered on one job and open on another is counted, by where the answer went; the same job again is not; no word is kept', () => {
  const s = fresh(), lines = [], log = (area, text, fields) => lines.push(fields), trace = [{label: ASKED, outcome: 'left'}, {label: 'Never asked before', outcome: 'left'}, {label: 'Town', outcome: 'filled'}];
  assert.equal(countOpenAgain(s, trace, {url: `${JOB}2`, log}), 0);
  answered(s).forget('s1');
  assert.equal(countOpenAgain(s, trace, {url: JOB, log}), 0, 'the same job filled again');
  assert.equal(countOpenAgain(s, trace, {url: `${JOB}2`, log}), 1);
  assert.deepEqual(lines, [{open: 2, again: 1, by: {checked: 1}}]);
  assert.doesNotMatch(JSON.stringify(s.settings().answeredQuestions), /Linux|Ten|example/);
  const other = fresh(); answered(other).forget('s1');
  assert.notDeepEqual(Object.keys(other.settings().answeredQuestions), Object.keys(s.settings().answeredQuestions), 'keyed per install: the same question looks different on another');
});
