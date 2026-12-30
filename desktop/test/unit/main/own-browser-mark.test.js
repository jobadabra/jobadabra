// Guard: safety — a job held at a robot check is marked "open in Jobadabra's browser" (`opened_in_window`) by the store's own hand-over before the app's own browser shows it, so the hidden copy
// closes and nothing automatic fills, continues or sends it again; never over a press (owner, 24 Dec 2026, the Safety line's new last sentence; lib/own-browser-jobs.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const URL_ = 'https://jobs.example.test/held', READY = {answer: 'ready', step: 'final', submitControl: 'Send', confidence: 1, botCheck: false};
async function rig() {
  const app = {id: 'app', url: URL_, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], records = new Map(), closed = [];
  const call = async (_storage, entity, method, args) => ({
    'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); },
  })[`${entity}.${method}`]?.() ?? null;
  const now = () => 1e12, store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt'});
  const saved = [];
  const terminals = {saveNow: () => saved.push(records.get('s1')?.background?.reason), list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(now()).toISOString()}; records.set(item.id, record); return record; }};
  const browser = {ready: () => true, start: async () => ({owner: 'o1'}), pageSocket: async () => null, closeSession: async id => { closed.push(id); return true; }};
  const controller = createBackgroundApplyController({}, {store, now, started: 0, config: () => ({mode: 'fill', chosenAt: 'chosen'}), uuid: () => 's1', terminals, browser,
    stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  await controller.enqueue([app], 'fill');
  await controller.handle({action: 'poll', owner: 'o1'});
  const look = async page => controller.handle({action: 'ready', owner: 'o1', session: 's1', ...(await controller.judgment({background: {owner: 'o1', session: 's1'}, sketch: {url: URL_}}, READY)),
    requiredComplete: true, factsOnly: true, pageCurrent: true, safe: true, ...page});
  await look({siteCheck: true});   // held at the site's check, as lib/check-resume.js leaves it
  return {store, controller, closed, saved, stored: () => store.read(URL_)};
}

test('a job held at a check becomes "open in Jobadabra\'s browser" and its hidden copy closes', async () => {
  const {controller, closed, stored} = await rig();
  assert.equal((await stored()).reason, 'captcha_runtime');
  const handed = await controller.handOver('s1', async () => null, 'opened_in_window');
  assert.equal(handed.ok, true);
  const state = await stored();
  assert.deepEqual([state.reason, state.manualOverride, state.maxAutomation], ['opened_in_window', true, 'background'], 'the mark, and the Background limit the check set stays');
  assert.deepEqual(closed, ['s1'], 'the hidden copy is closed: only one copy can be sent');
});

test('nothing automatic continues or refills a job open in Jobadabra\'s browser, also after a restart', async () => {
  const {store, controller} = await rig();
  await controller.handOver('s1', async () => null, 'opened_in_window');
  assert.equal(await store.carryOn(URL_, 's1', {mode: 'fill', pageGone: true}), null, 'continue-application refuses it');
  assert.equal(await store.endHandoff(URL_, 's1', {pageGone: true}), null, 'Fill it again does not end it');
  assert.equal(await store.restore(URL_, 's1'), null, 'a restart does not queue it again');
});

test('a check whose Submit may have been pressed keeps its press: the mark is refused', async () => {
  const {store, controller, closed} = await rig();
  await store.handoff(URL_, 's1', 'o1', 'submission_outcome_unknown');   // the person's own press on the page, no receipt
  const handed = await controller.handOver('s1', async () => null, 'opened_in_window');
  assert.equal(handed.ok, false);
  assert.equal((await store.read(URL_)).reason, 'submission_outcome_unknown');
  assert.deepEqual(closed, [], 'nothing closed, nothing moves');
});

test('once moved, the job never goes back to the hidden, automated Chrome: no claim, no poll command', async () => {
  const {store, controller} = await rig();
  await controller.handOver('s1', async () => null, 'opened_in_window');
  assert.deepEqual([(await store.claim(URL_, 's1', 'o1')).ok, (await store.claim(URL_, 's1', 'o1')).why], [false, 'handed-over'], 'the hidden browser cannot take it');
  const polled = await controller.handle({action: 'poll', owner: 'o1'});
  assert.equal(polled.jobs.filter(job => job.session === 's1').length, 0, 'no poll opens it in the hidden browser again');
  assert.equal(polled.checks.filter(check => check.session === 's1').length, 0, 'nor checks it there');
});

// Why (30 Dec 2026, the apply suite's bot-check restart step): the row is written 1.5 s after a change, and an app killed inside that wait came back saying "at a check" for a job already in Jobadabra's browser.
test('the mark is on this Mac at once, not after the save\'s wait', async () => {
  const {controller, saved} = await rig();
  await controller.handOver('s1', async () => null, 'opened_in_window');
  assert.equal(saved.at(-1), 'opened_in_window');
});
