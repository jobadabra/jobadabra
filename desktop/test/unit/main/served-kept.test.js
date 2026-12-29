// Guard: safety — a form our servers filled goes on here with Continue (A118): every step's answers come back, the sign-in is never written in the clear, the copy goes when the application ends, and
// Continue never sends nor shows for a job that may have been sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms, KEEP_DAYS} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {refillMode} from '../../../lib/refill-mode.js';
import {buttonOf, nextStep, readyStep} from '../../../renderer/next-step.js';
import {liveButtons, liveCard} from '../../../renderer/live-card.js';

const NOW = Date.UTC(2026, 11, 22, 8), JOB = 'https://jobs.example.test/apply', LAST = `${JOB}/step-2`;
const HANDOFF = {url: LAST, storage: {cookies: [{name: 'sid', value: 'secret-cookie', domain: 'jobs.example.test', path: '/'}]},
  snapshot: {fields: [{id: 'salary', type: 'text', label: 'Expected salary', value: '120000'}], files: []},
  night: {role: 'form', answers: [{field: 'why', label: 'Why us?', answer: {field: 'why', value: 'The on-call work.', use: 'fill'}}, {field: 'salary', label: 'Expected salary', answer: {field: 'salary', value: 'old', use: 'fill'}}]}};
const folder = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'served-')); t.after(() => fs.rmSync(dir, {recursive: true, force: true})); return dir; };
const asked = (kept, field, label, at = JOB) => kept.answersFor(`${at}#jobpilotto-fill=s1`, [{field, label}], JOB)?.answers.map(each => each.value);
const seal = text => Buffer.from(text).toString('base64'), unseal = text => Buffer.from(text, 'base64').toString();

test('every step\'s answers are kept and the form starts again from the job\'s address; the last page wins over the night\'s', t => {
  const dir = folder(t), kept = createKeptForms(dir, {now: () => NOW, seal, unseal});
  const saved = kept.saveServed('s1', JOB, HANDOFF);
  assert.equal(saved.start, JOB);
  assert.deepEqual([asked(kept, 'why', 'Why us?'), asked(kept, 'salary', 'Expected salary', LAST)], [['The on-call work.'], ['120000']]);
  assert.ok(!fs.readFileSync(path.join(dir, 's1.json'), 'utf8').includes('secret-cookie'), 'the sign-in is sealed');
  assert.equal(saved.cookies[0].value, 'secret-cookie');
});

test('with nothing to seal with, no cookie is kept; LinkedIn and an empty page keep nothing', t => {
  const dir = folder(t), kept = createKeptForms(dir, {now: () => NOW});
  assert.deepEqual(kept.saveServed('s1', JOB, HANDOFF).cookies, []);
  assert.ok(!fs.readFileSync(path.join(dir, 's1.json'), 'utf8').includes('secret-cookie'));
  assert.equal(kept.saveServed('s2', 'https://www.linkedin.com/jobs/view/1', HANDOFF), null);
  assert.equal(kept.saveServed('s3', JOB, {url: JOB, snapshot: {fields: []}}), null);
  assert.deepEqual(fs.readdirSync(dir).filter(name => name.endsWith('.json')), ['s1.json']);
});

test('the copy goes when the application is sent or cancelled, and after 30 days; "It was not sent" keeps it', t => {
  let clock = NOW;
  const kept = createKeptForms(folder(t), {now: () => clock, seal, unseal});
  const keeper = createFormKeeper({kept, page: async () => null, send: async () => {}, log: () => {}});
  for (const ended of [{state: 'receipt_confirmed'}, {state: 'needs_user_handoff', manualOverride: true, reason: 'cancelled'}]) {
    assert.equal(keeper.keepServed('s1', JOB, HANDOFF), true);
    keeper.settle('s1', ended);
    assert.equal(keeper.has('s1', JOB), false, ended.reason || ended.state);
  }
  keeper.keepServed('s1', JOB, HANDOFF);
  keeper.settle('s1', {state: 'needs_user_handoff', manualOverride: true, reason: 'filled_on_server'});
  assert.equal(keeper.has('s1', JOB), true, 'its own state keeps it');
  keeper.settle('s1', {state: 'needs_user_handoff', manualOverride: true, reason: 'not_sent'});   // A325: the application goes on with these answers
  assert.equal(keeper.has('s1', JOB), true, 'said not sent');
  clock += KEEP_DAYS * 24 * 3600000;
  assert.equal(keeper.has('s1', JOB), false);
});

const served = (more = {}) => ({state: 'needs_user_handoff', mode: 'fill', reason: 'filled_on_server', kept: true, manualOverride: true, server: {saved: true, until: NOW + 3600000}, ...more});
const item = background => ({id: 's1', url: JOB, title: 'SRE', company: 'Acme', kind: 'form', background});

test('the card and the row say Continue, with no Open in my browser and no Send; Continue fills and never sends', () => {
  for (const background of [served(), served({reason: 'server_needs_you', server: {saved: true, why: 'answer', left: 2}})]) {
    const card = liveCard(background);
    assert.deepEqual(liveButtons(card), {row: ['fillAgain'], menu: ['skip']});
    // Why-changed (A333, owner, 24 Dec 2026, on the picture): with questions it names, the card asks first: Answer while a box is open, then Continue (it keeps the answers, then fills). Until then it was Continue alone.
    assert.deepEqual([liveButtons({...card, asks: 2, open: 2}).row, liveButtons({...card, asks: 2, open: 0}).row], [['answerHere'], ['continueFilling']], 'with questions left: Answer, then Continue');
    assert.match(card.note, /saved on this computer\. Continue puts them back/);
    assert.equal(/Only Send is left/.test(`${card.title} ${card.note}`), background.reason === 'filled_on_server', 'never "only Send" with answers missing');
    assert.equal(buttonOf(nextStep(item(background), {}, NOW)), 'Continue');
    assert.equal(buttonOf(readyStep(item(background), {})), 'Continue', 'the Ready to send row, too');
    assert.equal(refillMode(background).mode, 'fill');
  }
});

test('with no copy here the card stays as before; a job that was or may have been sent never offers Continue', () => {
  for (const background of [served({kept: false}), served({server: {until: NOW + 3600000}})]) {
    const card = liveCard(background);
    assert.deepEqual(liveButtons(card).row, ['openBrowser']);
    assert.match(card.note, /^Open it in your browser/);
  }
  for (const background of [served({state: 'receipt_confirmed', reason: '', submittedAt: NOW}), served({state: 'manual_submit_required', reason: 'submission_outcome_unknown', submittedAt: NOW, unsurePress: true})]) {
    assert.ok(!liveButtons(liveCard(background)).row.includes('fillAgain'), background.state);
    assert.notEqual(buttonOf(nextStep(item(background), {}, NOW)), 'Continue', background.state);
  }
});

test('a form our servers filled nothing of says so, and Continue fills it here; a reason they gave stays named (A270)', () => {
  const empty = served({kept: false, reason: 'server_needs_you', server: {until: NOW + 3600000, empty: true, why: 'signin'}}), card = liveCard(empty);
  assert.equal(card.title, 'Our servers could not fill this form');
  assert.match(card.note, /^This site asks you to sign in\. Nothing was filled\. Continue fills it on this computer/);
  assert.ok(!/put back|are saved on/.test(card.note), 'no answers are promised');
  assert.deepEqual(liveButtons(card), {row: ['fillAgain'], menu: ['skip']});
  assert.deepEqual(nextStep(item(empty), {}, NOW), ['Continue', {fresh: true}]);
  assert.equal(refillMode(empty).mode, 'fill', 'nothing is sent by itself');
});
