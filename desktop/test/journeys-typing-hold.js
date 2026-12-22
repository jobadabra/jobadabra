// Journey (A176), registered by journeys.test.js: while the person's cursor is in a field they typed in, nothing is sent; the job is not handed back, and it goes once they leave the field.
// The real store and controller; `typing` is what the extension reports (extension/hand-in-field.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';

async function rig() {
  const app = {id: 'app', url: 'https://jobs.example.test/typed', stage: 'Kit ready', fit: 90}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], records = new Map();
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events;
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  let time = 1000;
  const store = createBackgroundApplyStore({}, {call, now: () => time, realNow: () => time, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(time).toISOString()}; records.set(item.id, record); return record; }};
  const controller = createBackgroundApplyController({}, {store, now: () => time, started: 0, config: () => ({mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 5}}), uuid: () => 'session1', terminals,
    browser: {ready: () => true, start: async () => ({owner: 'owner'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  const check = async typing => {
    const proof = await controller.judgment({background: {owner: 'owner', session: 'session1'}, sketch: {page: 'the only step'}}, {answer: 'ready', step: 'final', submitControl: 'Send', confidence: 1, botCheck: false});
    return controller.handle({action: 'ready', owner: 'owner', session: 'session1', ...proof, requiredComplete: true, pageCurrent: true, safe: true, factsOnly: true, ...(typing === undefined ? {} : {typing})});
  };
  await controller.enqueue([app], 'auto');
  await controller.handle({action: 'poll', owner: 'owner'});
  return {check, controller, events, records, later: ms => { time += ms; }};
}

test('journey: the wait is over but their cursor is still in a field: nothing is reserved or sent, the job is not handed back, and it goes once they leave', async () => {
  const {check, events, records, later} = await rig();
  await check(true);
  later(6 * 60000);
  const held = await check(true);
  assert.notEqual(held.submit, true);
  assert.notEqual(held.manual, true, 'held, never handed back');
  assert.deepEqual(events, [], 'no attempt is reserved');
  assert.equal(records.get('session1').background.typing, true, 'the app knows why it waits');
  const sent = await check(false);
  assert.equal(sent.submit, true, JSON.stringify(sent));
  assert.equal(records.get('session1').background.typing, undefined);
});

test('journey: the hold only takes away: what is not sent without it is not sent with it', async () => {
  for (const typing of [undefined, false, true]) {
    const {check} = await rig();
    assert.notEqual((await check(typing)).submit, true, `before the wait is over: ${typing}`);
  }
  const {controller, events} = await rig();
  assert.deepEqual(await controller.handle({action: 'typing', owner: 'owner', session: 'session1'}), {ok: true});
  assert.deepEqual(events, []);
});

test('journey: while it waits for them the card says so, not that it is sending', async () => {
  const {liveCard} = await import('../renderer/live-card.js');
  const card = typing => liveCard({state: 'waiting_to_submit', dueAt: 1, ...(typing ? {typing: true} : {})}, null, {now: () => 2});
  assert.deepEqual([card(true).title, card(true).note, card(true).stop], ['Finish typing, then click outside the box', 'Your application is sent after that.', true]);
  assert.notEqual(card(false).title, card(true).title);
});

test('journey: a job that moved on keeps no typing flag', async () => {
  const {createExtensionNews} = await import('../lib/background-news.js');
  const news = createExtensionNews({});
  news.note({id: 'one'}, true);
  assert.deepEqual(news.card('one', 'waiting_to_submit'), {typing: true});
  for (const state of ['needs_user_handoff', 'receipt_confirmed', 'submitting', 'filling']) assert.deepEqual(news.card('one', state), {}, state);
});
