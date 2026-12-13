// A hidden fill that stands still goes to the person (lib/fill-progress.js), on a fake clock.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {STILL_MS, createFillProgress} from '../../../lib/fill-progress.js';

const MIN = 60000;
const rig = () => { let at = 1e12, busy = false; const progress = createFillProgress({now: () => at, answering: () => busy}); return {progress, wait: ms => { at += ms; }, ai: value => { busy = value; }}; };
// The app's own timer looks every 30 s, until something stands still or `ms` are over.
const looks = (kit, ms, ids = ['a'], each = () => {}) => {
  for (let gone = 30000; gone <= ms; gone += 30000) { kit.wait(30000); each(); const found = kit.progress.still(ids); if (found.length) return {found, after: gone}; }
  return {found: [], after: null};
};

// Why (13 Dec 2026, live check; coordinator of the Scheduled apply plan): an application on a dead page stood on "Filling" for good and kept every form read and the queue waiting.
test('ten minutes without a sign, counted from the last one: the fill stands still', () => {
  const kit = rig();
  assert.deepEqual(kit.progress.still(['a']), [], 'the first look starts its clock');
  assert.deepEqual(looks(kit, 9 * MIN).found, []);
  kit.progress.sign('a');
  assert.deepEqual(looks(kit, 9.5 * MIN).found, [], 'a sign starts the ten minutes again');
  assert.deepEqual(looks(kit, MIN).found, ['a']);
  assert.equal(STILL_MS, 10 * MIN);
});

test('a long form that still moves is never cut, and one that stands does not hide behind it', () => {
  const kit = rig();
  kit.progress.still(['long', 'dead']);
  let n = 0;
  const {found, after} = looks(kit, 60 * MIN, ['long', 'dead'], () => { if (++n % 16 === 0) kit.progress.sign('long'); });   // a sign every 8 minutes
  assert.deepEqual([found, after], [['dead'], 10 * MIN]);
  assert.deepEqual(looks(kit, 60 * MIN, ['long'], () => { if (++n % 16 === 0) kit.progress.sign('long'); }).found, []);
});

test('while our AI works on a question nothing is cut; the page then has two minutes to go on', () => {
  const kit = rig();
  kit.progress.still(['a']);
  kit.ai(true);
  assert.deepEqual(looks(kit, 15 * MIN).found, []);
  kit.ai(false);
  assert.deepEqual(looks(kit, 1.5 * MIN).found, []);
  assert.deepEqual(looks(kit, MIN).found, ['a']);
});

test('a computer that slept counts as no time at all', () => {
  const kit = rig();
  kit.progress.still(['a']);
  looks(kit, 3 * MIN);
  kit.wait(8 * 60 * MIN);   // no look ran: it slept
  assert.deepEqual(kit.progress.still(['a']), []);
  assert.deepEqual(looks(kit, 9 * MIN).found, []);
  assert.deepEqual(looks(kit, 2 * MIN).found, ['a']);
});

test('a job that is no longer filling is forgotten: coming back it starts anew', () => {
  const kit = rig();
  kit.progress.still(['a']);
  looks(kit, 9 * MIN);
  kit.progress.still([]);
  kit.wait(30000);
  assert.deepEqual(kit.progress.still(['a']), []);
  assert.deepEqual(looks(kit, 9 * MIN).found, []);
});

// Why (13 Dec 2026, live check): a hidden application on a dead page stood on "Filling" for good, and every form read waited behind it. The real store decides here, so a late press is refused by the same gate as in the app.
test('a fill that stands still for ten minutes goes to the person, and nothing of it can press Submit after that, however late the extension wakes up', async () => {
  let at = 1e12;
  const app = {id: 'app', url: 'https://jobs.example.test/still', stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], records = new Map(), notices = [];
  const call = async (_storage, entity, method, args) => ({
    'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); },
  })[`${entity}.${method}`]();
  const config = {mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 0}}, realNow = () => at;
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(at).toISOString()}; records.set(item.id, record); return record; }};
  const controller = createBackgroundApplyController({}, {store: createBackgroundApplyStore({}, {call, now: realNow, realNow, uuid: () => 'attempt'}), now: realNow, started: 0, config: () => config, uuid: () => 'session1', terminals,
    browser: {ready: () => true, start: async () => ({owner: 'owner'}), wake: async () => true}, stop: () => false, port: 1, token: () => 'fictional', notify: (...args) => notices.push(args), log: () => {}});
  const looks = async minutes => { const handed = []; for (let n = 0; n < minutes * 2; n++) { at += 30000; handed.push(...await controller.sweepStalled()); } return handed; };
  const body = {background: {owner: 'owner', session: 'session1'}, sketch: {page: 'same'}}, answer = {answer: 'ready', step: 'final', submitControl: 'Send', confidence: 1, botCheck: false};
  const late = async () => ({action: 'ready', owner: 'owner', session: 'session1', ...(await controller.judgment(body, answer)), requiredComplete: true, safe: true, factsOnly: true});
  await controller.enqueue([app], 'auto');
  assert.deepEqual((await controller.handle({action: 'poll', owner: 'owner'})).jobs.map(job => job.session), ['session1']);
  const judgedBefore = await late();   // a verdict from before, used after the hand-over
  assert.deepEqual(await looks(9), []);
  controller.moved('session1');
  assert.deepEqual(await looks(9), [], 'a field was filled: the ten minutes count from there');
  const proof = await late();
  assert.deepEqual(await looks(2), ['session1']);
  assert.deepEqual([records.get('session1').background.state, records.get('session1').background.reason], ['needs_user_handoff', 'no_progress']);
  assert.equal(notices.length, 1);
  const poll = await controller.handle({action: 'poll', owner: 'owner'});
  assert.deepEqual([poll.jobs, poll.checks, poll.handoffs.map(each => each.session)], [[], [], ['session1']], 'the extension is told to stop, and the place is free');
  for (const payload of [judgedBefore, proof, await late()]) assert.notEqual((await controller.handle(payload)).submit, true);
  assert.deepEqual(events, [], 'no press was ever reserved');
  controller.moved('session1');
  at += 60 * 60000;
  assert.deepEqual((await controller.handle({action: 'poll', owner: 'owner'})).checks, []);
  assert.equal(records.get('session1').background.state, 'needs_user_handoff');
});
