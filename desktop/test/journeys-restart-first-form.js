// Guard: data — after a restart the forms that come back are looked at before the ones that wait for the person, and no form is handed to the browser before its own look.
// Why (24 Dec 2026, the owner's app.log on 0.9.109): 14 forms were held and 5 come back. All 14 were looked at side by side and the first poll read every one again, so the first form opened 57 s after the start.
// Loaded by unit/main/journeys.test.js; the real controller and the real store rules, only the store's calls are stood in. Everyone here is made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {asComing, startComing} from '../lib/background-continue.js';
import {rowStatus} from '../renderer/drawer-status.js';
import {sessionCard} from '../renderer/live-card.js';

const BEFORE = Date.parse('2026-12-24T04:00:00Z'), RESTART = BEFORE + 3600000, owner = 'new-browser';
const urlOf = id => `https://jobs.example.test/${id}`;

/** An app that closed with `theirs` forms waiting for the person and `back` forms still filling, started again. -> {controller, store, calls: [[job, method]], open}. */
async function restarted({theirs, back, elsewhere = {}}) {
  const ids = [...theirs, ...back], sections = new Map(), calls = [];
  let time = BEFORE;
  const call = async (_storage, entity, method, args) => {
    const id = ids.find(each => args.url === urlOf(each) || args.app_id === `app-${each}`);
    calls.push([id, method]);
    await new Promise(done => { setTimeout(done, 2); });
    if (entity === 'applications' && method === 'get') return {id: `app-${id}`, url: urlOf(id), stage: (time === RESTART && elsewhere[id]) || 'Kit ready'};
    if (entity === 'applications' && method === 'section') return sections.get(`${id} ${args.name}`) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(`${id} ${args.name}`, args.markdown); return undefined; }
    return [];
  };
  const makeStore = () => createBackgroundApplyStore({}, {call, now: () => time, realNow: () => time, uuid: () => 'attempt', log: () => {}});
  const old = makeStore();
  for (const id of ids) { await old.queue(urlOf(id), id, 'fill', {mode: 'fill', chosenAt: 'chosen'}); await old.claim(urlOf(id), id, 'old-browser'); }
  for (const id of theirs) await old.handoff(urlOf(id), id, 'old-browser', 'captcha_runtime');
  const records = [], told = [], logged = [];
  for (const id of ids) records.push({id, url: urlOf(id), startedAt: new Date(BEFORE).toISOString(), background: {...await old.read(urlOf(id))}});
  time = RESTART; calls.length = 0;
  const store = makeStore(), terminals = {list: () => records, record: id => records.find(each => each.id === id), report: (id, note) => told.push([id, note.message])};
  const controller = createBackgroundApplyController({}, {store, terminals, keeper: null, started: RESTART, now: () => time, stop: () => false, config: () => ({mode: 'fill'}), token: () => 'fictional', uuid: () => 'proof', notify: () => {},
    waiting: {add: () => {}}, log: (_area, text, facts) => logged.push([text, facts]), browser: {start: async () => ({owner}), wake: () => {}}, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {controller, store, calls, records, told, logged};
}
const poll = controller => controller.handle({action: 'poll', owner});

test('scenario: 9 forms wait for the person and 5 come back: the 5 are looked at first, and no form is read twice before the first opens', async () => {
  const theirs = Array.from({length: 9}, (_, i) => `theirs-${i}`), back = Array.from({length: 5}, (_, i) => `back-${i}`);
  const {controller, calls, logged} = await restarted({theirs, back});
  const sweep = controller.sweepInterrupted();
  let first = await poll(controller);
  while (!first.jobs.length) first = await poll(controller);
  const before = calls.length, last = calls.findLastIndex(([id, method]) => back.includes(id) && method === 'set_section');
  assert.ok(first.jobs.every(({session}) => back.includes(session)), 'a form that waits for the person is never opened');
  assert.ok(last >= 0 && calls.findIndex(([id]) => theirs.includes(id)) > calls.findIndex(([id, method]) => back.includes(id) && method === 'set_section'), 'a form that comes back is queued before any other is looked at');
  await sweep;
  await poll(controller);
  const said = logged.filter(([text]) => text === 'first form opened again after the start').map(([, facts]) => facts);
  assert.equal(said.length, 1, 'said once');
  assert.ok(said[0].forms >= 1 && said[0].msSinceStart > 0 && said[0].storeCalls >= before && said[0].storeCalls < 60, JSON.stringify(said[0]));
  for (const id of theirs) assert.equal(calls.filter(each => each[0] === id && each[1] === 'section').length <= 1, true, `${id} is read once`);
  await poll(controller);
  for (const id of theirs) assert.equal(calls.filter(each => each[0] === id && each[1] === 'section').length, 1, `${id} is read once, by its own look`);
  if (process.env.SHOW_CALLS) console.log('store calls until the first form is handed to the browser:', before);
});

test('A292: until the app has looked at it, a form that comes back by itself is said to be coming back, in its row and in its drawer, with nothing for the person to press', async () => {
  const held = {id: 'r', url: urlOf('r'), kind: 'form', startedAt: new Date(BEFORE).toISOString(), background: {mode: 'fill', state: 'ready_for_review', readyAt: 1, readyToSendAt: 1, kept: true}};
  const others = {pressed: {...held, id: 'p', background: {...held.background, submittedAt: 5}}, check: {...held, id: 'c', background: {...held.background, state: 'needs_user_handoff', reason: 'captcha_runtime', manualOverride: true}}, stopped: {...held, id: 's', stuck: 'stopped'}};
  startComing([held, ...Object.values(others)]);
  const shown = asComing(held), row = rowStatus(shown), drawer = sessionCard(shown, {closed: true});   // the drawer has just found the page gone
  assert.deepEqual([row.kind, row.title, drawer.kind, drawer.title], ['reopening', 'Reopening your filled form', 'waiting', 'Reopening your filled form']);
  assert.equal(shown.background.readyToSendAt, 1, 'it keeps its place in Ready to send');
  for (const [name, item] of Object.entries(others)) assert.equal(asComing(item), item, `${name}: its own words`);
  const now = {...held, stuck: 'stopped'};
  assert.equal(asComing(now), now, 'a Stop pressed meanwhile is shown at once');
  startComing([]);
});

test('A292: once looked at, each form says its own state again, also one that does not come back', async () => {
  const {controller, records, told, store} = await restarted({theirs: ['wall'], back: ['one', 'gone']});
  startComing(records);
  assert.deepEqual(records.map(each => asComing(each) !== each), [false, true, true]);
  const look = store.interrupted;
  store.interrupted = async (url, ...rest) => (url === urlOf('gone') ? null : look(url, ...rest));
  await controller.sweepInterrupted();
  assert.deepEqual(records.map(each => asComing(each) !== each), [false, false, false]);
  assert.ok(told.some(([id]) => id === 'gone') && told.some(([id]) => id === 'one'), 'the window hears of both');
});

test('a job sent or dismissed elsewhere while the app was closed is not opened again and nothing of it is sent: its own look reads the store at the start, without waiting for the Notion check', async () => {
  const elsewhere = {sent: 'Applied', gone: 'Dismissed'}, {controller, store, calls, records} = await restarted({theirs: [], back: ['sent', 'gone', 'open'], elsewhere});
  await controller.sweepInterrupted();
  const opened = [];
  for (let round = 0; round < 4; round += 1) opened.push(...(await poll(controller)).jobs.map(job => job.session));
  assert.deepEqual([...new Set(opened)], ['open']);
  for (const id of Object.keys(elsewhere)) {
    assert.ok(calls.some(([job, method]) => job === id && method === 'get'), `${id}: its row was read in the store itself`);
    const state = await store.read(urlOf(id));
    assert.deepEqual([state.submittedAt || 0, !!state.attempt], [0, false], `${id}: no Send`);
  }
  assert.equal(records.length, 3);
});
