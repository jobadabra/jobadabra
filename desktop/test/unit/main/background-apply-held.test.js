// Why a filled form is held (`held`): stored with the hand-over it belongs to, shown to the window, and gone as soon as the run moves on. Why (20 Dec 2026, coordinator 27): the row
// "Check that your files are attached" could not be told from any unfinished form, and one that stays after the files are in would ask about nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {FILE_NOT_IN, HOLDS, heldWords} from '../../../lib/background-apply-words.js';
import * as review from '../../../lib/review.js';
import {siteCheckOpen} from '../../../lib/site-check.js';
import {nextStep, readyStep} from '../../../renderer/next-step.js';

const URL_ = 'https://jobs.example.test/held', CONFIG = {mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 0}};
const READY = {answer: 'ready', step: 'final', submitControl: 'Send', confidence: 1, botCheck: false};
async function rig(mode = 'auto') {
  const app = {id: 'app', url: URL_, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], records = new Map();
  const call = async (_storage, entity, method, args) => ({
    'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); },
  })[`${entity}.${method}`]?.() ?? null;
  const now = () => 1e12, store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(now()).toISOString()}; records.set(item.id, record); return record; }};
  const controller = createBackgroundApplyController({}, {store, now, started: 0, config: () => ({...CONFIG, mode}), uuid: () => 's1', terminals, browser: {ready: () => true, start: async () => ({owner: 'o1'})},
    stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  await controller.enqueue([app], mode);
  await controller.handle({action: 'poll', owner: 'o1'});
  const look = async (page, answer = READY) => controller.handle({action: 'ready', owner: 'o1', session: 's1', ...(await controller.judgment({background: {owner: 'o1', session: 's1'}, sketch: {url: URL_}}, answer)),
    requiredComplete: true, factsOnly: true, pageCurrent: true, safe: true, ...page});
  return {store, look, shown: () => records.get('s1').background};
}

test('A195: a site check the form reports keeps a Full automation run from Ready, even when the judge sees no robot check', async t => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-check-')), 'review.json');
  t.after(() => fs.rmSync(path.dirname(file), {recursive: true, force: true}));
  fs.writeFileSync(file, JSON.stringify([{id: 's1', check: true}]));
  review.persist(file, ['s1']);
  const {look, shown} = await rig('auto');
  const out = await look({});
  assert.deepEqual([out.manual, out.reason], [true, 'captcha_runtime']);
  assert.deepEqual([shown().state, shown().reason], ['manual_submit_required', 'captcha_runtime'], 'the existing bot-check hand-over: nothing is sent');
  fs.writeFileSync(file, JSON.stringify([{id: 's1', check: false}]));
  review.persist(file, ['s1']);
  assert.equal(siteCheckOpen('s1'), false);
});

test('a form held for its files says so to the window, with the state and reason it always had', async () => {
  const r = await rig();
  assert.equal((await r.look({safe: false, held: [FILE_NOT_IN]})).manual, true);
  assert.deepEqual([r.shown().state, r.shown().reason, r.shown().held], ['needs_user_handoff', 'incomplete_or_uncertain', ['file_not_in']]);
});

test('the judge\'s own reading of the file is the same hold; an accepted file is none', async () => {
  const r = await rig();
  await r.look({}, {...READY, answer: 'needs_person', submitControl: '', fileState: 'too_large'});
  assert.deepEqual(r.shown().held, [FILE_NOT_IN]);
  assert.deepEqual([heldWords([], {fileState: 'accepted'}), heldWords(undefined, {}), heldWords('file_not_in', null), heldWords(['a page word', 'password_field'], {})], [[], [], [], ['password_field']]);
});

test('a form held for anything else carries no `held`, and neither does one that goes out', async () => {
  const r = await rig();
  await r.look({requiredComplete: false});
  assert.equal('held' in r.shown(), false);
  const sent = await rig();
  assert.equal((await sent.look({held: []})).submit, true);
  assert.equal('held' in (await sent.store.read(URL_)), false);
});

const ON = {
  'an answer in the drawer': store => store.resume(URL_, 's1', 'o1'),
  'a restarted browser': store => store.restore(URL_, 's1'),
  'Fill it again on a closed page': store => store.carryOn(URL_, 's1', {mode: 'auto', pageGone: true}),
  'a new run after Fill it again': async store => { await store.endHandoff(URL_, 's1', {pageGone: true}); return store.queue(URL_, 's2', 'auto', CONFIG); },
  'the person\'s Cancel': store => store.handoff(URL_, 's1', 'o1', 'cancelled'),
};
for (const [name, go] of Object.entries(ON)) test(`${name}: the old hold is gone`, async () => {
  const r = await rig();
  await r.look({safe: false, held: [FILE_NOT_IN]});
  assert.ok((await r.store.read(URL_)).held, 'held before');
  const moved = await go(r.store);
  assert.ok(moved && moved.ok !== false, 'the run moved on');
  assert.equal('held' in (await r.store.read(URL_)), false);
});

// Why (20 Dec 2026, coordinator 27): a job with a question and a held file shows its question first. Answering it must not let the form go on with the file unproven.
for (const [mode, proven] of [['auto', 'waiting_to_submit'], ['fill', 'ready_for_review']]) test(`${mode}: the question is answered while a file is held: the form is checked again, and only a proven file lets it go on`, async () => {
  const r = await rig(mode), row = pending => nextStep({id: 's1', kind: 'form', status: 'input', background: {...r.shown(), pending}})[0];
  const isOn = async () => (await r.store.read(URL_)).state;
  await r.look({safe: false, requiredComplete: false, held: [FILE_NOT_IN]});
  assert.equal(row(['What is your notice period?']), 'AnswerNamed', 'the question first');
  await r.store.resume(URL_, 's1', 'o1');
  assert.equal(await isOn(), 'filling', 'the answer alone never makes it ready or sends it');
  const again = await r.look({safe: false, held: [FILE_NOT_IN]});   // the question is in, the file still is not
  assert.notEqual(again.submit, true);
  assert.equal(await isOn(), 'needs_user_handoff');
  assert.equal(row([]), 'CheckFiles', 'now the row asks for the files');
  await r.store.resume(URL_, 's1', 'o1');
  const sent = await r.look({held: []});   // positive control: the same form with its file proven goes on
  assert.equal(sent.submit === true, mode === 'auto');
  assert.ok([proven, 'submitting'].includes(await isOn()), await isOn());
});

// Why (A39, 20 Dec 2026, coordinator 27): an optional CV field our file does not fit leaves a Background form ready, and the person could send it without a CV and not know it.
test('a Background form ready without a file we had: its row asks to check the files, until the form is judged with nothing held', async () => {
  const r = await rig('fill'), row = () => readyStep({id: 's1', kind: 'form', status: 'input', background: r.shown()})[0];
  assert.equal((await r.look({held: [FILE_NOT_IN, 'password_field']})).review, true, 'still ready: Background never sends, so nothing is stopped');
  assert.deepEqual([r.shown().state, r.shown().held, row()], ['ready_for_review', [FILE_NOT_IN], 'CheckFiles'], 'only the file is named on a ready form');
  await r.look({held: []});
  assert.deepEqual([r.shown().state, 'held' in r.shown(), row()], ['ready_for_review', false, 'ReviewSend']);
});

test('a Background form ready with an optional field we had nothing for keeps its row', async () => {
  const r = await rig('fill');
  await r.look({held: []});
  assert.equal('held' in r.shown(), false);
  assert.equal(readyStep({id: 's1', kind: 'form', status: 'input', background: r.shown()})[0], 'ReviewSend');
});

test('the words the store keeps are the ones the check before Submit names', () => {
  const source = fs.readFileSync(new URL('../../../../extension/background-submit.js', import.meta.url), 'utf8');
  const list = /const stops = \{([\s\S]*?)\n {2}\};/.exec(source)?.[1] || '';
  assert.deepEqual([...list.matchAll(/^ {4}(\w+):/gm)].map(([, word]) => word).sort(), [...HOLDS].sort(), 'add the new stop to HOLDS (lib/background-apply-words.js)');
});
