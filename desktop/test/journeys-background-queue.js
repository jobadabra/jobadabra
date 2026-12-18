// Journey: Background queues two jobs, the first a multi-step form; both fill at once and the multi-step one goes on to its last step (owner, 5 Nov 2026: "We want to be
// able to run 10 sessions in parallel, headless"; replaces #2646's one at a time). Real store and controller.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {submissionPage} from '../../extension/background-submit.js';

// One in-memory store behind the real store interface: two Applications rows with ready kits.
function rig(config = {mode: 'fill', chosenAt: 'chosen'}) {
  const apps = new Map(), sections = new Map(), events = [], records = new Map();
  for (const name of ['multi', 'single']) {
    const app = {id: `app-${name}`, url: `https://jobs.example.test/${name}`, stage: 'Kit ready', fit: 90, company: 'Fictional Cloud'};
    apps.set(app.url, app);
    sections.set(`${app.id}:📝 Application kit`, '```json\n{"eligible":true,"answers":[]}\n```');
  }
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return apps.get(args.url) || null;
    if (entity === 'applications' && method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events;
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  let time = 1000, ids = 0;
  const store = createBackgroundApplyStore({}, {call, now: () => time, realNow: () => time, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => {
    const record = {...item, startedAt: new Date(time).toISOString()}; records.set(item.id, record); return record;
  }};
  const controller = createBackgroundApplyController({}, {store, now: () => time, started: 0, config: () => config, uuid: () => `session${++ids}`, terminals,
    browser: {ready: () => true, start: async () => ({owner: 'owner'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []},
    port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  const poll = async () => (await controller.handle({action: 'poll', owner: 'owner'})).jobs.map(job => job.session);
  const report = async (session, step, page, seen = {}, judged = {}) => {
    time += 1000;
    const proof = await controller.judgment({background: {owner: 'owner', session}, sketch: {page}}, {answer: 'ready', step, submitControl: step === 'final' ? 'Send' : '', confidence: 1, botCheck: false, ...judged});
    return controller.handle({action: 'ready', owner: 'owner', session, ...proof, requiredComplete: true, pageCurrent: true, safe: true, factsOnly: true, ...seen});
  };
  return {apps: [...apps.values()], controller, poll, report, events, forget: () => records.clear()};
}

test('journey: Background fills two queued jobs at once; the multi-step one goes on past its middle step while the other is filled', async () => {
  const {apps, controller, poll, report} = rig();
  const queued = await controller.enqueue(apps, 'fill');
  assert.deepEqual(queued.sessions, ['session1', 'session2']);
  assert.deepEqual(await poll(), ['session1', 'session2'], 'both jobs start together');
  const middle = await report('session1', 'middle', 'step 1 of 2');
  assert.equal(middle.continue, true, 'the multi-step form passed its middle step and goes on filling');
  const other = await report('session2', 'final', 'the only step');
  assert.equal(other.review, true, 'the second form is filled meanwhile and waits for the person');
  assert.deepEqual(await poll(), [], 'nothing launches twice');
  const done = await report('session1', 'final', 'step 2 of 2');
  assert.equal(done.review, true, 'the multi-step form is filled to its end');
});

// Live test on a copy of real data (13 Dec 2026): the first run's form was filled, the app came back without that session, and Apply answered "Started" with the old, closed form.
test('journey: a form filled by a session this app no longer has is filled again, not shown as ready; one still open is kept', async () => {
  const {apps: [job], controller, poll, report, forget} = rig();
  await controller.enqueue([job], 'fill');
  assert.deepEqual(await poll(), ['session1']);
  assert.equal((await report('session1', 'final', 'the only step')).review, true);
  assert.deepEqual((await controller.enqueue([job], 'fill')).sessions, ['session1'], 'the open form is kept: nothing is filled twice');
  forget();
  const {sessions: [again]} = await controller.enqueue([job], 'fill');
  assert.notEqual(again, 'session1', 'a run of its own, not the closed form');
  assert.deepEqual(await poll(), [again], 'and it really opens the form');
});

// Why (14 Dec 2026, owner: "Send it (Recommended)"): a checked job "Can be applied automatically" was filled and never sent, because the AI had answered its optional open question. The page is the extension's own last check.
test('journey: Full automation sends a form whose open question the AI answered; an unfinished answer, and Background, wait for the person', async t => {
  const button = {tagName: 'BUTTON', textContent: 'Send', getClientRects: () => [1], getBoundingClientRect: () => ({left: 0, top: 0, width: 20, height: 20}), contains: el => el === button};
  const why = {tagName: 'TEXTAREA', type: 'textarea', id: 'why', name: 'why', value: 'I like this work.', getClientRects: () => [1], checkValidity: () => true, getAttribute: () => null};
  const look = async (mode, kind) => {
    const found = {'[data-jobadabra-draft]': [why], [`[data-jobadabra-draft=${kind}]`]: [why]};
    Object.assign(globalThis, {__jobadabraAsked: {open: () => [], unproven: () => []}, location: {href: 'https://jobs.example.test/single'}, getComputedStyle: () => ({visibility: 'visible', display: 'block'}),
      document: {querySelectorAll: query => (query.startsWith('button') ? [button] : query.startsWith('input') ? [why] : found[query] || []), elementFromPoint: () => button, title: 'Apply', body: {innerText: 'Apply'}}});
    return submissionPage('inspect', {control: 'Send', mode});
  };
  t.after(() => { for (const name of ['__jobadabraAsked', 'location', 'getComputedStyle', 'document']) delete globalThis[name]; });
  for (const [mode, kind, sent] of [['auto', 'draft', true], ['auto', 'outline', false], ['fill', 'draft', false]]) {
    const {apps: [job], controller, poll, report} = rig({mode, chosenAt: '2026-12-14T08:00:00Z', autoConfirmedAt: '2026-12-14T08:00:00Z', auto: {waitMin: 0}});
    await controller.enqueue([job], mode);
    await poll();
    const answer = await report('session1', 'final', 'the only step', await look(mode, kind));
    assert.deepEqual([answer.submit === true, answer.manual === true], [sent, !sent], `${mode} ${kind}`);
  }
});

test('journey: contradictory or stale readiness hands off before reserving', async () => {
  const browserReports = [{requiredComplete: false}, {pageCurrent: false}, {pageCurrent: undefined}, {safe: false}];
  const judgments = [{needs: 'Citizenship'}, {needsKind: 'upload'}, {loginWall: true}, {accountCreation: true},
    {blockedKind: 'error'}, {nextControl: 'Continue'}];
  for (const [seen, judged] of [...browserReports.map(seen => [seen, {}]), ...judgments.map(judged => [{}, judged])]) {
    const {apps: [job], controller, events, poll, report} = rig({mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 0}});
    await controller.enqueue([job], 'auto');
    assert.deepEqual(await poll(), ['session1']);
    const answer = await report('session1', 'final', 'the only step', seen, judged);
    assert.deepEqual([answer.manual, answer.reason, events.length], [true, 'incomplete_or_uncertain', 0], JSON.stringify([seen, judged]));
  }
});
