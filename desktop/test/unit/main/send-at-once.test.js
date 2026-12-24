// The person's own Send says Sent as soon as the site confirms: its reserved attempt is written beside the job's chain, retried, and added again after a quit (A298 follow-up, 24 Dec 2026).
// Guard: safety — the press is saved before the click (no save, no click), a second Send stays refused, and the attempt is never lost nor turned into Sent by the repair.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const NOW = Date.parse('2026-12-24T05:16:00Z');
const URL = 'https://jobs.example.test/sent-at-once', LINKEDIN = 'https://www.linkedin.com/jobs/view/123', SESSION = 's-now', OWNER = 'hidden-browser';
const RESERVED = 'Background submit reserved';
const judged = {answer: 'ready', step: 'final', submitControl: 'Send application', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'};

/** A store whose events.add waits for `release()` (a slow store) or fails `fails` times; events are kept once per source_id, as src/stores does. */
function rig({fails = 0, url = URL, log = () => {}} = {}) {
  const sections = new Map(), events = [], calls = [];
  let release = () => {}, gate = null, failSave = false;
  const call = async (_s, entity, method, args) => {
    calls.push(`${entity}.${method}`);
    if (entity === 'applications' && method === 'get') return args.url === url ? {id: 'job-1', url, stage: 'Kit ready'} : null;
    if (method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (method === 'set_section') { if (failSave) throw new Error('database is locked'); sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'events' && method === 'add') {
      if (gate) await gate;
      if (fails > 0) { fails--; throw new Error('store busy'); }
      if (!events.some(e => e.app_id === args.app_id && e.source_id === args.source_id)) events.push(args);
      return args;
    }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  let n = 0;
  const waits = [];
  const store = createBackgroundApplyStore({}, {call, log, now: () => NOW, realNow: () => NOW, uuid: () => `attempt-${++n}`, wait: ms => { waits.push(ms); return Promise.resolve(); }});
  return {store, events, calls, waits, slow: () => { gate = new Promise(done => { release = done; }); }, release: () => release(), heal: () => { fails = 0; }, failSave: on => { failSave = on; }};
}
async function readyForm(options) {
  const r = rig(options), url = options?.url || URL;
  await r.store.queue(url, SESSION, 'fill', {mode: 'fill', chosenAt: '2026-12-24T05:00:00Z'});
  await r.store.claim(url, SESSION, OWNER);
  assert.equal((await r.store.ready(url, SESSION, OWNER, judged)).state, 'ready_for_review');
  return r;
}
const settle = () => new Promise(done => setImmediate(done));
const reserved = r => r.events.filter(e => e.kind === RESERVED);

test('a slow store: the Send answers at the click and the site\'s confirmation is Sent at once; the attempt is written after', async () => {
  const r = await readyForm();
  r.slow();
  assert.deepEqual(await r.store.personPress(URL, SESSION, async () => ({ok: true})), {ok: true}, 'answered without waiting for the reservation');
  assert.equal((await r.store.read(URL)).state, 'submitting', 'saved as pressed before the answer');
  assert.equal((await r.store.humanReceipt(URL, SESSION, OWNER, NOW)).state, 'receipt_confirmed', 'not queued behind the reservation');
  assert.equal(reserved(r).length, 0);
  r.release(); await settle(); await settle();
  assert.equal(reserved(r).length, 1, 'then written, once');
});

test('a failed reservation is tried again; still failing, the next start adds it, and an unclear end stays the person\'s question', async () => {
  const r = await readyForm({fails: 2});
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(reserved(r).length, 1, 'written on the third try');
  assert.ok(r.waits.length === 2, `waited before each retry: ${r.waits}`);
});

test('after a quit between the click and the reservation, the start adds it once, never Sent', async () => {
  const r = await readyForm();
  r.slow();
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  r.release(); await settle(); await settle();
  assert.equal(reserved(r).length, 1);
  const after = await r.store.interrupted(URL, SESSION, {quit: true, kept: true});
  assert.deepEqual([after.state, after.reason], ['needs_user_handoff', 'submission_outcome_unknown'], '"Was it sent?" stays the person\'s');
  assert.equal(reserved(r).length, 1, 'the same key: no second row');
});

test('every try failed and the app quit: the next start adds the reservation, and the end stays unclear, never Sent', async () => {
  const r = await readyForm({fails: 99});
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(reserved(r).length, 0, 'all tries failed');
  r.heal();   // the next start: the store answers again
  const after = await r.store.interrupted(URL, SESSION, {quit: true, kept: true});
  assert.equal(reserved(r).length, 1);
  assert.equal(reserved(r)[0].source_id, `background:${SESSION}:attempt-1`, 'the same key as the write it stands for');
  assert.deepEqual([after.state, after.reason], ['needs_user_handoff', 'submission_outcome_unknown']);
});

test('no saved press, no click: a failed write before the click presses nothing', async () => {
  const r = await readyForm();
  r.failSave(true);
  let clicked = false;
  await assert.rejects(r.store.personPress(URL, SESSION, async () => { clicked = true; return {ok: true}; }));
  assert.equal(clicked, false);
  assert.equal(reserved(r).length, 0);
});

test('a second Send is refused while the reservation is still on its way', async () => {
  const r = await readyForm();
  r.slow();
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  let again = false;
  assert.equal((await r.store.personPress(URL, SESSION, async () => { again = true; return {ok: true}; })).ok, false);
  assert.equal(again, false);
  r.release(); await settle();
});

test('a LinkedIn Send keeps its reservation before the answer, as its limits read it', async () => {
  const r = await readyForm({url: LINKEDIN});
  r.slow();
  let answered = false;
  const sent = r.store.personPress(LINKEDIN, SESSION, async () => ({ok: true})).then(result => { answered = true; return result; });
  await settle(); await settle();
  assert.equal(answered, false, 'waits for its reservation');
  r.release();
  assert.deepEqual(await sent, {ok: true});
  assert.equal(reserved(r).length, 1);
});

test('the press looks up the job\'s record from memory, and still reads its state from the store (the Submit gate)', async () => {
  const r = await readyForm();
  r.calls.length = 0;
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  assert.equal(r.calls.filter(c => c === 'applications.get').length, 0, 'the record id never changes');
  assert.ok(r.calls.includes('applications.section'), 'the gate reads the state from the store');
});

test('at start, a sent Send of the last week missing its reservation gets it; nothing else moves (coordinator 27; review on #5376: the window\'s record has no humanPressAt)', async () => {
  const r = await readyForm({fails: 99});
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  await r.store.humanReceipt(URL, SESSION, OWNER, NOW);
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(reserved(r).length, 0, 'the app quit before any try worked');
  r.heal();
  const state = await r.store.read(URL);
  const row = {id: SESSION, url: URL, background: {mode: state.mode, state: state.state, submittedAt: state.submittedAt || 0}};   // the fields the controller's cache() keeps: no humanPressAt
  assert.equal('humanPressAt' in row.background, false);
  await r.store.reserveSent([{...row, background: {...row.background, submittedAt: NOW - 8 * 86400000}}, {id: 'other', url: URL, background: {state: 'submitting', submittedAt: NOW}}]);
  assert.equal(reserved(r).length, 0, 'older than a week, or not sent: left alone');
  await r.store.reserveSent([row]); await r.store.reserveSent([row]);
  assert.equal(reserved(r).length, 1, 'added once');
  assert.equal((await r.store.read(URL)).state, 'receipt_confirmed', 'its state stays');
});

test('at start, a failed repair is logged, never silent (review on #5376)', async () => {
  const lines = [], r = await readyForm({fails: 99, log: (...line) => lines.push(line)});
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  const state = await r.store.humanReceipt(URL, SESSION, OWNER, NOW);
  for (let i = 0; i < 6; i++) await settle();
  lines.length = 0;
  await r.store.reserveSent([{id: SESSION, url: URL, background: {state: state.state, submittedAt: state.submittedAt}}]);
  assert.equal(reserved(r).length, 0);
  assert.ok(lines.some(([, words]) => /reservation could not be added at start/.test(words)), JSON.stringify(lines));
});

test('the start runs the repair after the start-up moves, on its own and directly (review on #5376)', async () => {
  const {readFileSync} = await import('node:fs');
  const source = readFileSync(new globalThis.URL('../../../lib/background-handlers.js', import.meta.url), 'utf8');
  assert.match(source, /void \(touchJobs \? moves\.catch\(\(\) => \{\}\) : Promise\.resolve\(\)\)\.then\(repair\);/, 'after the start-up moves, beside the look');
  assert.match(source, /apply\.repairSent\(\)\.catch\(error => appLog/);
  const controller = readFileSync(new globalThis.URL('../../../lib/background-apply-controller.js', import.meta.url), 'utf8');
  assert.match(controller, /repairSent: \(\) => store\.reserveSent\(terminals\.list\(\)\)/);
});
