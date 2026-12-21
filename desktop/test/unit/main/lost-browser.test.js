// Guard: data — the hidden browser goes away while a job is being filled: the job comes back once by itself, then it is the person's; nothing pressed is ever started again.
// Why (20 Dec 2026, A26; the owner's log of 17 Dec): two jobs stood ten silent minutes on a browser that was gone. Fake clock and browser, the real controller, store and watch; no site.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {FILL_HANDOVER, GIVE_UP_MS, createFillWatch, createHeldWatch} from '../../../lib/browser-unanswered.js';
import {STILL_MS, createFillProgress} from '../../../lib/fill-progress.js';

const LOOK = 30000;

/** The watch alone: jobs with a state, a browser that is alive, hung or gone. `back` = what a restart brings back. */
function rig({states, back = id => id, up = true, health = async () => 'ok', reopens = false}) {
  let at = 1e12, gone = false, port = true;
  const jobs = Object.entries(states).map(([id, state]) => ({id, background: {state}})), handed = [], starts = [];
  const restore = () => { for (const job of jobs) if (back(job.id) && ['filling', 'waiting_to_submit'].includes(job.background.state)) job.background.state = reopens ? 'filling' : 'queued'; };   // reopens: the new browser opened it again before the watch looked
  const progress = createFillProgress({now: () => at});
  const watch = createFillWatch({terminals: {list: () => jobs}, progress, kept: back, reachable: () => port, running: async () => !gone, check: async () => { const said = await health(); if (said === 'restarted') restore(); return said; },
    revive: async () => { starts.push(at); if (!up) return false; gone = false; restore(); return true; },
    handOver: async id => { const job = jobs.find(item => item.id === id); if (!FILL_HANDOVER.includes(job.background.state)) return false; handed.push(id); jobs.find(job => job.id === id).background.manualOverride = true; return true; }});
  return {handed, starts, progress, lose: () => { gone = true; }, port: open => { port = open; }, set: (id, state) => { jobs.find(job => job.id === id).background.state = state; },
    async looks(ms) { for (let gone_ = 0; gone_ < ms; gone_ += LOOK) { at += LOOK; await watch.sweep(); } }};
}

test('a browser that is gone under two fills is started again at the next look, and both jobs go on', async () => {
  const kit = rig({states: {a: 'filling', b: 'filling'}});
  await kit.looks(LOOK);
  kit.lose();
  await kit.looks(LOOK);
  assert.deepEqual([kit.starts.length, kit.handed], [1, []], 'within one look, not ten minutes');
});

test('lost a second time, a job goes to the person; the one beside it that was never lost comes back', async () => {
  const kit = rig({states: {a: 'filling', b: 'queued'}});
  kit.lose(); await kit.looks(LOOK);
  kit.set('a', 'filling'); kit.set('b', 'filling');
  kit.lose(); await kit.looks(LOOK);
  assert.deepEqual([kit.starts.length, kit.handed], [2, ['a']]);
});

test('a job the restart did not bring back, and every job when no browser starts, go to the person at once', async () => {
  const part = rig({states: {kept: 'filling', bare: 'waiting_to_submit'}, back: id => id === 'kept'});
  part.lose(); await part.looks(LOOK);
  assert.deepEqual(part.handed, ['bare']);
  const none = rig({states: {a: 'filling', b: 'filling'}, up: false});
  none.lose(); await none.looks(LOOK);
  assert.deepEqual(none.handed, ['a', 'b']);
});

test('a job the new browser opens again at once is not taken for one never brought back', async () => {
  const kit = rig({states: {a: 'filling', b: 'filling'}, back: id => id === 'a', reopens: true});
  kit.lose(); await kit.looks(LOOK);
  assert.deepEqual([kit.starts.length, kit.handed], [1, ['b']]);
});

test('a job lost again on a hung browser goes to the person, though that restart already queued it', async () => {
  const kit = rig({states: {a: 'filling'}, health: async () => 'restarted'});
  await kit.looks(STILL_MS + LOOK);   // the first restart brings it back
  assert.deepEqual(kit.handed, []);
  kit.set('a', 'filling');   // opened again, then silent again
  await kit.looks(STILL_MS + 2 * LOOK);
  assert.deepEqual(kit.handed, ['a']);
});

test('a fill waiting on our AI, and for two minutes after its answer, keeps its browser from being stopped', () => {
  let at = 0, answering = true;
  const progress = createFillProgress({now: () => at, answering: () => answering});
  const watch = createHeldWatch({now: () => at, terminals: {list: () => [{id: 'f', background: {state: 'filling'}}]}, past: id => progress.past(id), check: async () => 'ok', handOver: async () => true});
  progress.still(['f']);
  at += 4 * 60000; progress.still(['f']);
  assert.equal(watch.busy(), true, 'the AI still answers');
  answering = false; at += 60000;
  assert.equal(watch.busy(), true, 'within the grace after the answer');
  at += 2 * 60000;
  assert.equal(watch.busy(), false, 'silent past its limit with no AI: it protects nothing');
});

test('a press that was sent is never touched: no restart for it, no hand-over from here', async () => {
  const kit = rig({states: {sent: 'submitting'}});
  kit.lose(); await kit.looks(20 * LOOK);
  assert.deepEqual([kit.starts, kit.handed], [[], []]);
});

test('a slow fill on a living browser is asked about, not stopped; with no sign for six minutes it is the person\'s', async () => {
  const asked = [], kit = rig({states: {slow: 'filling'}, health: async () => { asked.push(1); return 'ok'; }});
  await kit.looks(STILL_MS);
  assert.equal(asked.length, 0);
  await kit.looks(2 * 60000);   // five minutes of silence
  assert.ok(asked.length > 0, 'the browser was asked');
  kit.progress.sign('slow');   // and then it moves
  await kit.looks(5 * 60000);
  assert.deepEqual(kit.handed, []);
  await kit.looks(GIVE_UP_MS - 4 * 60000);
  assert.deepEqual([kit.handed, kit.starts], [['slow'], []]);
});

test('while the app\'s own port is closed every job waits; once it opens, the lost browser is started and the job comes back', async () => {
  const kit = rig({states: {a: 'filling'}});
  await kit.looks(LOOK);
  kit.port(false); kit.lose();
  await kit.looks(2 * GIVE_UP_MS);
  assert.deepEqual([kit.starts, kit.handed], [[], []], 'no browser could have served it');
  kit.port(true);
  await kit.looks(LOOK);
  assert.deepEqual([kit.starts.length, kit.handed], [1, []]);
});

test('a fill on a living browser gets its full time again after the port was closed', async () => {
  const kit = rig({states: {a: 'filling'}});
  await kit.looks(LOOK);
  kit.port(false); await kit.looks(2 * GIVE_UP_MS); kit.port(true);
  await kit.looks(STILL_MS);
  assert.deepEqual([kit.starts, kit.handed], [[], []]);
});

test('a fill on a hung browser comes back with its restart', async () => {
  const answers = ['missed', 'restarted'], kit = rig({states: {a: 'filling'}, health: async () => answers.shift() || 'ok'});
  await kit.looks(STILL_MS + 3 * LOOK);
  assert.deepEqual([answers.length, kit.handed], [0, []]);
});

// The owner's 17 Dec, end to end: queued, opened, filling, the browser gone.
// Why (owner, 19 Dec 2026: "Yes, always continue (Recommended)"; agreed with ar, 21 Dec 2026): a job with nothing kept starts again from an empty form in its own mode the first time its browser dies,
// and goes to the person the second time; each loss is settled within one look, so the ten silent minutes cannot come back.
test('the controller: ten silent minutes cannot happen; a job with nothing kept starts again once in its own mode, is handed over with a reason the second time, and no Submit follows', async () => {
  let at = 1e12, alive = true;
  const app = {id: 'app', url: 'https://jobs.example.test/lost', stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], records = new Map(), starts = [];
  const call = async (_storage, entity, method, args) => ({
    'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); },
  })[`${entity}.${method}`]();
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(at).toISOString()}; records.set(item.id, record); return record; }};
  const controller = createBackgroundApplyController({}, {store: createBackgroundApplyStore({}, {call, now: () => at, realNow: () => at, uuid: () => 'attempt'}), now: () => at, started: 0,
    config: () => ({mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 0}}), uuid: () => 'session1', terminals,
    browser: {ready: () => true, start: async () => { starts.push(at); alive = true; return {owner: 'owner'}; }, kill: async () => false, running: async () => alive, wake: async () => { if (!alive) throw new Error('fetch failed'); return true; }},
    stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  await controller.enqueue([app], 'auto');
  await controller.handle({action: 'poll', owner: 'owner'});
  await controller.handle({action: 'filling', owner: 'owner', session: 'session1'});
  records.get('session1').background.state = 'filling';
  const before = starts.length;
  alive = false;
  at += LOOK;
  assert.deepEqual(await controller.sweepStalled(), [], 'the first loss is not handed over');
  assert.equal(starts.length, before + 1, 'a browser runs again, once');
  assert.deepEqual([records.get('session1').background.state, records.get('session1').background.mode, records.get('session1').background.manualOverride], ['queued', 'auto', false], 'queued again in its own mode');
  assert.deepEqual(events, [], 'nothing reserved, nothing sent');
  await controller.handle({action: 'poll', owner: 'owner'});
  await controller.handle({action: 'filling', owner: 'owner', session: 'session1'});
  records.get('session1').background.state = 'filling';
  alive = false;
  at += LOOK;
  assert.deepEqual(await controller.sweepStalled(), ['session1'], 'lost again: the person\'s, within one look');
  assert.deepEqual([records.get('session1').background.state, records.get('session1').background.reason], ['needs_user_handoff', 'no_progress']);
  assert.deepEqual(events, []);
});
