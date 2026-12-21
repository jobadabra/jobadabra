// Guard: data — a form handed to the person keeps what was filled, whatever the reason: after a quit, their Continue opens the same session with every answer, and only the open question is asked again.
// Owner, 21 Dec 2026: "being able to resume and send it at any time without starting from scratch". Seen live that day: 4 of 5 answers filled, handed over as 'no_progress', all lost at the next update, because
// only a captcha read the form at the hand-over and a quit skipped every form already handed over. The real store, controller, keeper and kept file; the engine call and the browser are stand-ins.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {fillAgain} from '../../../lib/fill-again.js';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {sessionTabUrl} from '../../../lib/session-tab.js';

const url = 'https://jobs.example.test/analyst', NOW = Date.parse('2026-12-21T10:00:00Z'), SESSION = 's1', config = {mode: 'fill', chosenAt: 'c1'};
const field = (name, value, more = {}) => ({id: name, name, field: name, label: `Question ${name}`, kind: 'text', type: 'text', value, ...more});
const FORM = ['a', 'b', 'c', 'd', 'e'], FILLED = FORM.map(name => field(name, name === 'e' ? '' : `answer ${name}`, {ours: true, ...(name === 'd' ? {type: 'choice', shown: 'answer d'} : {})}));   // d: answered with the page's own Yes/No buttons (live.mjs)
const FOUR = {a: 'answer a', b: 'answer b', c: 'answer c', d: 'answer d'};
// Every reason a run is handed over for while its page may hold a form and the person may go on with it.
const REASONS = ['no_progress', 'needs_user', 'incomplete_or_uncertain', 'judgment_unavailable', 'page_unavailable', 'page_moved', 'page_changed_or_incomplete', 'browser_session_unavailable',
  'captcha_runtime', 'bot_check_unknown', 'review_requested', 'submit_not_pressed', 'stopped'];

/** One job filling in the hidden browser, 4 of its 5 answers in the page, nothing kept yet. `page.fields` is what its tab shows; null: no tab. */
async function filling() {
  const app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map(), page = {fields: FILLED, reads: 0};
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'applications' && method === 'update') { Object.assign(app, args.fields); return null; }
    if (entity === 'events' && method === 'list') return [];
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'attempt'});
  const queued = await store.queue(url, SESSION, 'fill', config);
  sections.set('Background Apply', JSON.stringify({...queued, state: 'filling', owner: 'o1'}));
  const records = new Map([[SESSION, {id: SESSION, url, title: 'Analyst', company: 'Example Co', kind: 'form', outcome: '', startedAt: '2026-12-21T08:00:00Z', background: {mode: 'fill', state: 'filling', reason: '', manualOverride: false}}]]);
  const terminals = {list: () => [...records.values()], byUrl: () => records.get(SESSION) || null, record: id => records.get(id) || null, report: () => {}, remove: id => records.delete(id), clearStuck: () => {},
    startForm: given => (records.set(given.id, {...given, kind: 'form', outcome: ''}), records.get(given.id))};
  const kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'handed-')), {now: () => NOW});
  const keeper = createFormKeeper({kept, page: async () => (page.fields ? 'ws://page' : null), read: async () => { page.reads++; return page.fields && {url: sessionTabUrl(url, SESSION), storage: {cookies: []}, snapshot: {fields: page.fields, files: []}}; }, send: async () => {}, readMs: 200});
  const start = owner => createBackgroundApplyController({}, {store, keeper, terminals, uuid: () => 'new', started: NOW - 1000, now: () => NOW, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}, config: () => config,
    browser: {ready: () => true, start: async () => ({owner}), wake: () => {}, closeSession: async () => { page.fields = null; return true; }, sessionsWithPage: async () => new Set(page.fields ? [SESSION] : [])}, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  const values = () => Object.fromEntries((kept.answersFor(sessionTabUrl(url, SESSION), FILLED)?.answers || []).map(each => [each.field, each.value]));
  return {start, page, records, kept, store, values, asked: () => (kept.answersFor(sessionTabUrl(url, SESSION), FILLED)?.rest || FORM.map(name => ({field: name}))).map(each => each.field)};
}
const handOver = async (app, reason) => (reason === 'stopped' ? (await app.handle({action: 'poll', owner: 'o1'}), app.stopOne(SESSION)) : app.handle({action: 'manual', owner: 'o1', session: SESSION, reason}));
const settled = () => new Promise(resolve => { setTimeout(resolve, 20); });   // a Stop lands first and reads its page after

for (const reason of REASONS) test(`handed over as ${reason}, then a quit: Continue brings the 4 answers back in the same session and asks only the open question`, async () => {
  const w = await filling(), app = w.start('o1');
  await handOver(app, reason);
  await settled();
  assert.equal((await w.store.read(url)).reason, reason);
  w.page.fields = null;   // the app is gone at once: nothing had time to read the page again
  const next = w.start('o2');
  await next.sweepInterrupted();
  assert.equal((await w.store.read(url)).session, SESSION);
  const at = await w.store.read(url);
  if (at.manualOverride) {
    const result = await fillAgain(w.records.get(SESSION), {controller: next, read: job => w.store.read(job)});
    assert.deepEqual([result.ok, result.how, result.sessions], [true, 'kept', [SESSION]], result.error);
  } else assert.equal(at.state, 'queued', 'it went on by itself');
  assert.deepEqual(w.values(), FOUR);
  assert.deepEqual(w.asked(), ['e'], 'no answer already given is asked again');
  assert.equal(w.records.size, 1, 'one row');
});

test('a quit, an update or a sleep reads a form that waits for the person, with what they typed since: theirs wins over the fill', async () => {
  const w = await filling(), app = w.start('o1');
  await handOver(app, 'no_progress');
  w.page.fields = [field('a', 'typed by the person', {ours: false}), ...FILLED.slice(1, 4), field('e', 'their last answer', {ours: false})];
  assert.equal(await app.keepForms(), 1);
  assert.deepEqual(w.values(), {...FOUR, a: 'typed by the person', e: 'their last answer'});
  assert.deepEqual(w.kept.read(SESSION).answers.filter(each => each.answer.mine).map(each => each.field).sort(), ['a', 'e'], 'no later fill takes their place');
});

test('a page that cannot be read, or that came back empty, never replaces the better copy', async () => {
  const w = await filling(), app = w.start('o1');
  await handOver(app, 'no_progress');
  w.page.fields = FORM.map(name => field(name, ''));
  await app.keepForms();
  assert.deepEqual(w.values(), FOUR, 'the site loaded the page again');
  w.page.fields = null;
  await app.keepForms();
  await handOver(app, 'page_unavailable');
  assert.deepEqual(w.values(), FOUR, 'no page to read');
});

test('a cancelled job, a posting that is gone and a page with no form keep nothing', async () => {
  for (const reason of ['cancelled', 'posting_gone', 'no_form']) {
    const w = await filling(), app = w.start('o1');
    await handOver(app, reason);
    await app.keepForms();
    assert.equal(w.kept.read(SESSION), null, reason);
  }
});

test('a page where the form was never reached makes no first copy; a sign-in page never replaces the form\'s', async () => {
  const early = await filling(), first = early.start('o1');
  early.page.fields = [field('search', '')];
  await handOver(first, 'needs_user');
  await first.keepForms();
  assert.equal(early.kept.read(SESSION), null, 'nothing was filled: Continue starts afresh, as before');
  const w = await filling(), app = w.start('o1');
  await handOver(app, 'no_progress');
  w.page.fields = [field('login', 'someone@example.test')];
  await handOver(app, 'sign_in_required');
  assert.deepEqual([w.values(), w.kept.read(SESSION).answers.length], [FOUR, 4]);
});

test('the hand-over is saved before its page is read, and a page that never answers holds nothing up for long', async () => {
  const w = await filling(), app = w.start('o1'), slow = w.kept.read;
  let savedFirst = null;
  w.kept.read = id => { savedFirst ??= w.store.read(url); return slow(id); };
  await handOver(app, 'no_progress');
  assert.equal((await savedFirst).reason, 'no_progress');
  const hung = await filling();
  Object.defineProperty(hung.page, 'reads', {get: () => 0, set: () => { throw new Error('the page broke'); }});
  await handOver(hung.start('o1'), 'no_progress');
  assert.deepEqual([(await hung.store.read(url)).reason, hung.kept.read(SESSION)], ['no_progress', null]);
});
