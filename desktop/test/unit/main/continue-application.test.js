// Continue on a closed form: the same session goes on, with the kept answers, or with the saved answers and the kit when nothing was kept (lib/continue-application.js).
// Why (20 Dec 2026, found by ae, via coordinator 27; in 0.9.74): the press ended the old run as 'stopped', which deletes its kept form, so every answer and the person's own edits were lost.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fillAgain} from '../../../lib/fill-again.js';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {sessionTabUrl} from '../../../lib/session-tab.js';

const url = 'https://jobs.example.test/analyst', NOW = Date.parse('2026-12-20T10:00:00Z');
const field = (name, value) => ({id: name, name, field: name, label: `Question ${name}`, kind: 'text', type: 'text', value});
const FIRST = ['a', 'b', 'c', 'd', 'e'].map(name => field(name, `answer ${name}`));
const EDITED = [field('a', 'the person changed this'), {...field('b', ''), emptied: true}, ...FIRST.slice(2)];   // `emptied`: by the person's own hand (ready-fill/live.mjs)
const page = fields => ({url: sessionTabUrl(url, 'old'), storage: {cookies: []}, snapshot: {fields, files: []}});

// The real store, controller, keeper and kept file; only the engine call and the browser are stand-ins. `pages`: the sessions whose tab is open, or null for a browser that does not answer.
function world(stored, {keep = true, pages = [], reserved = false, readiness = '', stage = 'Kit ready', readable = true, startedAt = '2026-12-20T08:00:00Z', woken = () => {}} = {}) {
  const app = {id: 'app', url, stage, apply_readiness: readiness}, sections = new Map([['Background Apply', JSON.stringify({version: 1, session: 'old', owner: 'o1', chosenAt: 'c-item', manualOverride: true, state: 'needs_user_handoff', reason: 'app_closed', ...stored})]]);
  const added = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'applications' && method === 'update') { Object.assign(app, args.fields); return null; }
    if (entity === 'events' && method === 'list') return [...(reserved ? [{app_id: 'app', kind: args.kind, source_id: 'background:old:x'}] : []), ...added.filter(event => event.kind === args.kind)];
    if (entity === 'events' && method === 'add') { added.push(args); return args; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const state = () => JSON.parse(sections.get('Background Apply')), first = state(), closed = [], wakes = [];
  let open = pages && new Set(pages);
  const records = new Map([['old', {id: 'old', url, title: 'Analyst', company: 'Example Co', kind: 'form', outcome: '', startedAt, background: {mode: first.mode, state: first.state, reason: first.reason, manualOverride: first.manualOverride}}]]);
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(r => r.url === u && !r.outcome).pop() || null, record: id => records.get(id) || null, report: () => {}, remove: id => records.delete(id),
    startForm: given => (records.set(given.id, {...given, kind: 'form', outcome: ''}), records.get(given.id))};
  const kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'continue-')), {now: () => NOW});
  if (keep) { kept.save('old', url, page(FIRST)); kept.save('old', url, page(EDITED)); }
  const keeper = createFormKeeper({kept, page: async id => (open?.has(id) ? 'ws://x' : null), read: async () => readable && page([...EDITED.slice(0, 4), field('e', 'typed a moment ago')]), send: async () => {}});
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'attempt'});
  const controller = createBackgroundApplyController({}, {store, keeper, terminals, uuid: () => 'new1-xyz', started: NOW - 1000, now: () => NOW, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}, config: () => ({mode: 'fill', chosenAt: 'c1'}),
    browser: {ready: () => true, start: async () => ({owner: 'o2'}), wake: async () => { wakes.push('wake'); const now = woken(); if (now !== undefined) open = now; return true; }, closeSession: async id => { closed.push(id); return open.delete(id); }, sessionsWithPage: async () => { const now = looking; looking = null; await now?.(); if (!open) throw new Error('no answer'); return new Set(open); }},
    reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  let looking = null;   // what happens once while the press looks for the page
  const stuck = [];
  const press = () => fillAgain(records.get('old'), {controller, read: next => store.read(next), noteStuck: (id, why) => stuck.push([id, why]), clearStuck: id => stuck.push([id, 'cleared'])});
  return {state, records, kept, store, controller, press, closed, sections, wakes, stuck, whileLooking: fn => { looking = fn; }};
}
const values = w => Object.fromEntries((w.kept.answersFor(sessionTabUrl(url, 'old'), FIRST)?.answers || []).map(each => [each.field, each.value]));

for (const mode of ['fill', 'auto']) {
  test(`a kept ${mode === 'auto' ? 'Full automation' : 'Background'} form goes on in its own session and mode with every answer and edit, and no question is left for the AI but the cleared one`, async () => {
    const w = world({mode, readyAt: 5, signature: 'sig', submitControl: 'Send', readyToSendAt: 7, allowIneligible: true, ...(mode === 'auto' ? {autoConfirmedAt: 'a-item', linkedinConfirmedAt: 'l-item'} : {})});
    const result = await w.press();
    assert.deepEqual([result.ok, result.how, result.sessions, result.capped], [true, 'kept', ['old'], ''], result.error);
    const now = w.state();
    assert.deepEqual([now.session, now.mode, now.state, now.manualOverride, now.reason], ['old', mode, 'queued', false, '']);
    assert.deepEqual([now.chosenAt, now.autoConfirmedAt || '', now.linkedinConfirmedAt || '', now.allowIneligible, now.readyToSendAt], ['c-item', mode === 'auto' ? 'a-item' : '', mode === 'auto' ? 'l-item' : '', true, 7], 'the item\'s own choices');
    assert.deepEqual([now.readyAt, now.signature, now.submitControl, now.restoredAt], [0, '', '', NOW], 'judged again, and the whole wait again');
    assert.deepEqual(values(w), {a: 'the person changed this', c: 'answer c', d: 'answer d', e: 'answer e'});
    assert.deepEqual(w.kept.answersFor(sessionTabUrl(url, 'old'), FIRST).rest.map(each => each.field), ['b'], 'the cleared answer never comes back');
    const polled = await w.controller.handle({action: 'poll', owner: 'o2'});
    assert.deepEqual(polled.jobs.map(job => [job.session, job.mode, job.restored]), [['old', mode, true]], 'its form opens again, and the poll does not hand it back as cut off');
    assert.equal(w.records.size, 1, 'one row');
  });
}

test('a kept form whose site asked a captcha, or whose job is kept at Background, goes on in Background', async () => {
  for (const [stored, capped] of [[{reason: 'captcha_runtime', state: 'manual_submit_required'}, 'captcha'], [{maxAutomation: 'background'}, 'limit'], [{autoConfirmedAt: ''}, 'unconfirmed']]) {
    const w = world({mode: 'auto', autoConfirmedAt: 'a-item', linkedinConfirmedAt: 'l-item', ...stored}), result = await w.press();
    assert.deepEqual([result.how, result.capped, w.state().mode, w.state().autoConfirmedAt, w.state().linkedinConfirmedAt], ['kept', capped, 'fill', '', '']);
    assert.equal((await w.store.claim(url, 'old', 'o2')).ok, true);
    const proof = {answer: 'ready', step: 'final', requiredComplete: true, safe: true, submitControl: 'Send', signature: 'sig'};
    await w.store.ready(url, 'old', 'o2', proof);
    assert.equal((await w.store.reserve(url, 'old', 'o2', proof, {mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1'})).submit, false, 'never sent by itself');
  }
});

// Owner, 20 Dec 2026, asked in session ar ("Should Stop keep the answers the app had put in the form?"): "Yes, keep them (Recommended)"; Cancel still deletes them.
test('Stop keeps the form, also what was typed last, and only the person\'s press goes on with it; Cancel deletes it', async () => {
  const live = {owner: 'o2', mode: 'auto', autoConfirmedAt: 'a-item', state: 'filling', reason: '', manualOverride: false}, recent = {startedAt: '2026-12-20T11:00:00Z', pages: ['old']};
  const w = world(live, recent);
  await w.controller.handle({action: 'poll', owner: 'o2'});
  await w.controller.stopOne('old');
  await new Promise(resolve => { setImmediate(resolve); });
  assert.deepEqual([w.state().reason, values(w).e, w.records.get('old').background.kept], ['stopped', 'typed a moment ago', true]);
  assert.equal(await w.store.restore(url, 'old'), null, 'a browser restart does not bring it back');
  assert.equal(await w.store.interrupted(url, 'old', {quit: true, kept: true}), null, 'nor does an app restart');
  const result = await w.press();
  assert.deepEqual([result.how, w.state().mode, w.state().state], ['kept', 'auto', 'queued']);
  const cancelled = world(live, recent);
  await cancelled.controller.handle({action: 'poll', owner: 'o2'});
  await cancelled.controller.cancel('old');
  assert.equal(cancelled.kept.read('old'), null);
  const quick = world(live, recent);
  await quick.controller.handle({action: 'poll', owner: 'o2'});
  await quick.controller.stopOne('old');
  await quick.press();   // before the Stop's own read of the page has landed
  await new Promise(resolve => { setImmediate(resolve); });
  assert.deepEqual([quick.state().state, quick.records.get('old').background.state], ['queued', 'queued']);
});

test('a run the person cancelled, one that was pressed, or a job already applied is never brought back', async () => {
  for (const [stored, options] of [[{reason: 'cancelled'}], [{reason: 'submission_outcome_unknown'}], [{reason: 'opened_in_browser'}], [{attempt: 'x'}], [{submittedAt: 5}], [{notSentAt: 5}], [{}, {reserved: true}], [{}, {stage: 'Applied'}]]) {
    const w = world({mode: 'fill', ...stored}, options);
    assert.equal(await w.store.carryOn(url, 'old', {mode: 'fill', pageGone: true}), null, JSON.stringify([stored, options]));
    assert.notEqual(w.state().state, 'queued');
  }
  const other = world({mode: 'fill', session: 'another'});
  assert.equal(await other.store.carryOn(url, 'old', {mode: 'fill', pageGone: true}), null, 'another session\'s run');
});

// Why-changed: with nothing kept it started a new session — owner, 21 Dec 2026, via coordinator 27: "We never want to reset a sessions. We just want to continue/resume until we get it done."
for (const mode of ['fill', 'auto']) {
  test(`with nothing kept a ${mode} application goes on under its own id, with its own choices, and its form opens from the start`, async () => {
    const w = world({mode, allowIneligible: true, readyToSendAt: 7, ...(mode === 'auto' ? {autoConfirmedAt: 'a-item'} : {})}, {keep: false}), result = await w.press();
    assert.deepEqual([result.ok, result.how, result.sessions], [true, 'fresh', ['old']], result.error);
    const now = w.state();
    assert.deepEqual([now.session, now.mode, now.state, now.chosenAt, now.autoConfirmedAt || '', now.allowIneligible, now.readyToSendAt], ['old', mode, 'queued', 'c-item', mode === 'auto' ? 'a-item' : '', true, 7]);
    assert.deepEqual([...w.records.keys()], ['old'], 'never a second application');
    assert.deepEqual((await w.controller.handle({action: 'poll', owner: 'o2'})).jobs.map(job => [job.session, job.restored]), [['old', true]], 'the browser opens it again under the same id');
  });
}

// A325 (24 Dec 2026, live on 0.9.110): "No, it wasn't" ended the session and its form of ten answers was "Not started" again.
test('after "No, it wasn\'t" the same application goes on with every answer and edit, in Background; an answer that ends it drops its form', async () => {
  const sent = {mode: 'auto', autoConfirmedAt: 'a-item', reason: 'submission_outcome_unknown', attempt: 'x', submittedAt: 5}, w = world(sent, {reserved: true, pages: ['old']});
  assert.equal(await w.controller.notSent(url, {keeps: true}), true);
  assert.deepEqual([w.closed, w.records.get('old').background.reason, w.state().notSentPressAt], [['old'], 'not_sent', 5], 'its page closes, and the attempt is noted');
  const result = await w.press();
  assert.deepEqual([result.ok, result.how, result.sessions, [...w.records.keys()], w.state().state, w.state().mode], [true, 'kept', ['old'], ['old'], 'queued', 'fill'], result.error);
  assert.deepEqual(values(w), {a: 'the person changed this', c: 'answer c', d: 'answer d', e: 'answer e'});
  const ended = world(sent, {reserved: true});
  await ended.controller.notSent(url);
  assert.deepEqual(values(ended), {});
});

// Guard: safety — one Send per application, also when it goes on with nothing kept: a press, a reserved press or a run the person ended is never queued under its old id.
test('with nothing kept, a pressed, reserved or applied application is not carried on', async () => {
  for (const [stored, options] of [[{reason: 'submission_outcome_unknown'}, {}], [{attempt: 'a1'}, {}], [{}, {reserved: true}], [{}, {stage: 'Applied'}]]) {
    const w = world({mode: 'fill', ...stored}, {keep: false, ...options}), result = await w.press();
    assert.equal(result.ok, false, JSON.stringify([stored, options]));
    assert.notEqual(w.state().state, 'queued');
  }
});

test('with nothing kept, an open page that cannot be read is closed and the application goes on; a browser that does not answer changes nothing', async () => {
  const open = world({mode: 'fill', reason: 'incomplete_or_uncertain'}, {keep: false, pages: ['old'], readable: false});
  assert.deepEqual([(await open.press()).ok, open.closed, open.state().session, open.state().state], [true, ['old'], 'old', 'queued']);
  const silent = world({mode: 'fill'}, {keep: false, pages: null}), result = await silent.press();
  assert.deepEqual([result.ok, result.busy, silent.state().state], [false, true, 'needs_user_handoff']);
});

test('a page still open is read first, then closed, so what was typed a moment ago comes along', async () => {
  const w = world({mode: 'fill', reason: 'incomplete_or_uncertain'}, {pages: ['old']}), result = await w.press();
  assert.deepEqual([result.how, w.closed, values(w).e], ['kept', ['old'], 'typed a moment ago'], result.error);
});

test('an open page that cannot be read stays open, and nothing is restarted from the older copy', async () => {
  const w = world({mode: 'fill', reason: 'incomplete_or_uncertain'}, {pages: ['old'], readable: false}), result = await w.press();
  assert.deepEqual([result.ok, result.busy, w.closed, w.state().state, values(w).e], [false, true, [], 'needs_user_handoff', 'answer e']);
});

test('a browser that does not answer changes nothing: the kept form stays', async () => {
  const w = world({mode: 'fill'}, {pages: null}), result = await w.press();
  assert.equal(result.ok, false);
  assert.deepEqual([w.state().state, w.state().reason, values(w).a], ['needs_user_handoff', 'app_closed', 'the person changed this']);
});

test('the window is told whether a form is kept', async () => {
  for (const keep of [true, false]) {
    const w = world({mode: 'fill', state: 'queued', reason: '', manualOverride: false}, {keep, startedAt: '2026-12-20T11:00:00Z'});
    await w.controller.handle({action: 'poll', owner: 'o2'});
    await w.controller.handle({action: 'poll', owner: 'o2'});
    assert.equal(w.records.get('old').background.kept, keep);
  }
});

// Coordinator 27, 20 Dec 2026: "One press while a fill is already running must not start a second one".
test('a second press changes nothing: while the first is at work, and once the form is filling again', async () => {
  const w = world({mode: 'fill'}), [one, two] = await Promise.all([w.press(), w.press()]);
  assert.deepEqual([one.sessions, two.sessions, w.records.size, w.state().session, w.state().state], [['old'], ['old'], 1, 'old', 'queued']);
  await w.store.claim(url, 'old', 'o2');
  const third = await w.press();
  assert.deepEqual([third.sessions, w.records.size, w.state().session, w.state().state], [['old'], 1, 'old', 'preflight'], 'the run goes on as it was');
});

test('the row knows a form the person opened again from one a restart reopened', async () => {
  const w = world({mode: 'fill'});
  await w.press();
  assert.equal(w.records.get('old').background.pressed, true);
  await w.store.interrupted(url, 'old', {quit: true});
  assert.equal(w.state().reopenedBy, '', 'a restart after the press is a restart');
});

// Why (A91, seen live by the owner, 21 Dec 2026, 0.9.84): Continue pressed seconds after an update, while the app was itself bringing the form back, ended that run and opened an empty one: 8 of 8 answers back to 0.
// The press had read the run as it was before the restart queued it, and took "it changed meanwhile" for "it may not go on".
for (const [when, before] of [
  ['before the restart looked at it', async () => {}],
  ['after the restart queued it', async w => { await w.store.restore(url, 'old'); }],
  ['after the browser took it', async w => { await w.store.restore(url, 'old'); await w.store.claim(url, 'old', 'o2'); }],
]) for (const during of [false, true]) {
  test(`Continue ${during ? `while the page is looked for, ${when}` : when}: the same application, its answers kept, and no second one`, async () => {
    const w = world({state: 'ready_for_review', reason: '', manualOverride: false, mode: 'fill', readyAt: NOW - 5000, readyToSendAt: 7, continues: 1});
    if (!during) await before(w);
    else w.whileLooking(() => before(w));
    const result = await w.press();
    assert.equal(result.ok, true, result.error);
    assert.notEqual(result.how, 'fresh');
    assert.deepEqual([result.sessions, w.records.size, w.state().session], [['old'], 1, 'old']);
    assert.ok(['queued', 'preflight'].includes(w.state().state) && w.state().reason === '', `still being reopened, not stopped: ${w.state().state} ${w.state().reason}`);
    assert.deepEqual(values(w), {a: 'the person changed this', c: 'answer c', d: 'answer d', e: 'answer e'});
  });
}

// Why (Claude review of #5107, 21 Dec 2026): the read after a refused carry-on was not caught, so Continue failed with a raw error; the old answer there was an empty form.
test('a stored run that cannot be read at the press changes nothing: try again, never an empty form', async () => {
  const w = world({mode: 'fill'}), {read, carryOn} = w.store;
  w.store.carryOn = async () => { w.store.read = async () => { throw new Error('database is locked'); }; return null; };
  const result = await w.press();
  Object.assign(w.store, {read, carryOn});
  assert.deepEqual([result.ok, result.busy, w.records.size, w.state().session], [false, true, 1, 'old']);
  assert.deepEqual(values(w), {a: 'the person changed this', c: 'answer c', d: 'answer d', e: 'answer e'});
});

// A331 (seen live in 0.9.112, session 7cce9b2b, via coordinator 27): Continue on a form the app's update closed answered {ok: false, busy: true} on every press, with no code and no words: the hidden
// browser did not answer whether the form's page was open, the toast said only "Could not continue" and the row never changed. A silent browser is woken once through the controller's own health check
// (it never starts a second browser; two misses restart it and every held form comes back), and the press asks again; one still silent says why, and its row keeps it until a press goes through.
test('A331: a browser that does not answer is woken once and asked again: the form goes on with its kept answers', async () => {
  const w = world({mode: 'fill'}, {pages: null, woken: () => new Set()});   // woken: it answers now, and the form's page is gone
  w.records.get('old').stuck = 'browser';   // an earlier silent press marked the row
  const result = await w.press();
  assert.deepEqual([result.ok, result.how, result.sessions], [true, 'kept', ['old']], result.error);
  assert.deepEqual(w.wakes, ['wake', 'wake'], 'the health check\'s one wake, then the wake the controller gives every reopened form');
  assert.deepEqual(w.stuck, [['old', 'cleared']], 'a mark from an earlier silent press goes');
});

test('A331: one still silent after the wake says why, in its code and its words, and its row keeps it', async () => {
  const w = world({mode: 'fill'}, {pages: null});
  const result = await w.press();
  assert.deepEqual([result.ok, result.code, result.busy], [false, 'browser-silent', true]);
  assert.match(result.error, /browser did not answer/);
  assert.match(result.why, /no answer/, 'the browser\'s own error, for the log');
  assert.deepEqual(w.stuck, [['old', 'browser']], 'the row says it after the toast is gone');
  assert.equal(w.state().state, 'needs_user_handoff', 'nothing changed: the kept form stays');
});
