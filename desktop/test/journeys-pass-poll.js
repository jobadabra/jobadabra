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

// Why (23 Dec 2026, A223; CI run 51207489446 and 22 Dec's 51025155496): a poll answered while the check stood lists the job as handed over; the pass landing while that list was being applied was undone
// by it, with no line, and the app's `resumed` start was then refused as "still at the check": a solved check held for good.
test('journey: a hand-over listed by a poll that the person\'s pass overtook holds nothing', async t => {
  const url = 'https://jobs.example.test/overtaken', marked = `${url}#jobpilotto-fill=s1`, app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], records = new Map();
  const call = async (_, entity, method, args) => ({'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); }})[`${entity}.${method}`]?.() ?? null;
  const now = () => 1e12, store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(now()).toISOString()}; records.set(item.id, record); return record; }};
  const controller = createBackgroundApplyController({}, {store, now, started: 0, config: () => ({mode: 'fill', chosenAt: 'chosen'}), uuid: () => 's1', terminals,
    browser: {ready: () => true, start: async () => ({owner: 'o1'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  await controller.enqueue([app], 'fill');
  await controller.handle({action: 'poll', owner: 'o1'});

  const had = [globalThis.chrome, globalThis.document], attributes = new Map(), told = [];
  const local = {backgroundOwner: 'o1', workerUrl: 'http://127.0.0.1:47111', token: 'fictional', backgroundApplySessions: {s1: {session: 's1', mode: 'fill', tab: 7, window: 3, url: marked, manualRequired: false}}}, session = {'session:7': 's1'};
  let between = null, listed = [];   // what runs right after the extension has read its rows, once: the person's pass, between the list's check of a row and its write
  const area = store => ({get: async keys => {
    const read = structuredClone(Object.fromEntries([keys].flat().filter(name => name in store).map(name => [name, store[name]])));
    if (between && 'backgroundApplySessions' in read) { const run = between; between = null; await run(); }
    return read;
  }, set: async value => { Object.assign(store, structuredClone(value)); }, remove: async () => {}});
  globalThis.document = {documentElement: {setAttribute: (name, value) => attributes.set(name, value), getAttribute: name => attributes.get(name) ?? null, removeAttribute: name => attributes.delete(name)}};
  globalThis.chrome = {storage: {local: area(local), session: area(session)}, tabs: {get: async () => ({id: 7, url: marked, windowId: 3, status: 'complete'}), query: async () => [], sendMessage: async () => {}},
    windows: {update: async () => ({})}, scripting: {executeScript: async ({func, args = []}) => (func ? [{frameId: 0, documentId: 'd1', result: await func(...args)}] : [])}};
  t.mock.method(globalThis, 'fetch', async (to, init) => {
    if (!String(to).endsWith('/extension/background-apply')) return {ok: true, status: 200, json: async () => ({ok: true})};
    const body = JSON.parse(init.body), answer = await controller.handle(body);
    told.push(body.action);
    if (body.action === 'poll' && answer.handoffs?.length) { listed = answer.handoffs; between = async () => { await pass(); }; }
    return {ok: true, status: 200, json: async () => answer};
  });
  let pass = async () => {};
  try {
    const stop = await import('../../extension/stop-state.js'), wasStopped = stop.isStopped();
    stop.restart();
    t.after(() => { if (wasStopped) stop.markStopped(Date.now()); });   // clock: relative the extension's Stop stamp is only compared with zero
    const {backgroundPage, backgroundCheckAgain, pollBackgroundApply, setBackgroundReader} = await import('../../extension/background-apply.js?overtaken');
    let wall = true;
    setBackgroundReader({askKind: async () => ({botCheck: wall}), readAgain: async () => {}});
    assert.equal(await backgroundPage(7, 'no-form', true), true);
    pass = async () => { wall = false; await backgroundCheckAgain(7); };
    const config = {workerUrl: local.workerUrl, token: local.token};
    await pollBackgroundApply(config);
    assert.equal(listed.length, 1, 'the poll listed the job as handed over');
    assert.ok(told.includes('check-passed'), 'the pass landed while that list was being applied');
    await pollBackgroundApply(config);   // the next poll sends the job again, resumed
    const saved = await store.read(url), row = local.backgroundApplySessions.s1;
    assert.deepEqual([saved.manualOverride, row.manualRequired, told.filter(action => action === 'manual').length], [false, false, 1], 'one hand-over, the first: the pass stands');
  } finally { [globalThis.chrome, globalThis.document] = had; }
});
