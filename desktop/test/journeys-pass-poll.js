// A solved check and the app's poll: the job the poll hands out while the pass is being taken must not be started over the still-held row.
// Why (22 Dec 2026, A200; main red, run 51055911216): that start was refused as "still at the check" and posted back as a new hand-over, so a solved check was held for good.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundSession} from '../../extension/background-session.mjs';
import {createCheckPassed} from '../../extension/check-passed.js';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';

test('journey: the person solves a check and a poll lands before the hold is lifted; the fill goes on', async () => {
  const url = 'https://jobs.example.test/polled', app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], records = new Map();
  const call = async (_, entity, method, args) => ({'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); }})[`${entity}.${method}`]?.() ?? null;
  const now = () => 1e12, store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(now()).toISOString()}; records.set(item.id, record); return record; }};
  const controller = createBackgroundApplyController({}, {store, now, started: 0, config: () => ({mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 0}}), uuid: () => 's1', terminals,
    browser: {ready: () => true, start: async () => ({owner: 'o1'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  await controller.enqueue([app], 'auto');
  const poll = async () => (await controller.handle({action: 'poll', owner: 'o1'})).jobs;
  const [first] = await poll();

  const stored = {}, tab = {id: 7, windowId: 3, url: first.url, status: 'complete'};
  let widget = false, checks = null;
  const chrome = {storage: {local: {get: async key => ({[key]: stored[key]}), set: async value => { Object.assign(stored, structuredClone(value)); }}}, tabs: {query: async () => [], get: async () => tab},
    windows: {create: async () => ({id: 3, tabs: [tab]}), get: async () => ({id: 3}), update: async () => ({})},
    scripting: {executeScript: async ({args: [remember]}) => [{frameId: 0, documentId: 'd1', result: remember ? !widget : widget}]}};
  globalThis.chrome = chrome;
  const owned = createBackgroundSession({chrome, parseMark: address => new URL(address).hash.match(/jobpilotto-fill=([^&]+)/)?.[1] || ''}), started = [];
  const tell = async (session, payload) => {
    const answer = await controller.handle({owner: 'o1', session, ...payload});
    if (payload.action === 'check-passed') for (const command of await poll()) started.push([command.resumed, await checks.start(command)]);   // the poll that lands in between
    return answer;
  };
  checks = createCheckPassed({owned: () => owned, tell, go: async () => {}, hold: async () => {}, done: () => {}, isStopped: () => false, jobOf: async () => url, note: () => {},
    judge: async () => true, reader: () => ({askKind: async () => null, readAgain: async () => {}})});
  await checks.start(first);
  await owned.requireManual('s1', 'captcha_preflight');
  await checks.held('s1', 7, false);
  await tell('s1', {action: 'manual', reason: 'captcha_preflight'});
  widget = true;   // the person solves it
  assert.equal(await checks.look('s1', {pressed: true}), 'on');
  assert.deepEqual(started, [[true, null]], 'the resumed job came mid-pass and was left for the next poll');
  const saved = await store.read(url);
  assert.deepEqual([saved.manualOverride, saved.state, await owned.mayContinue('s1')], [false, 'preflight', true]);
  const [again] = await poll();
  assert.equal((await checks.start(again)).ok, true, 'the next poll starts it over the lifted row');
});
