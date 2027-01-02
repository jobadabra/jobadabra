// Guard: privacy — the copy on our servers is sent only with the switch and the yes, never by the demo; every row the phone shows arrives in it (lib/store-run.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {oneAtATime} from '../../../lib/home-move.js';
import {phoneLists} from '../../../lib/phone-lists.js';
import {leftOut, recordsOf} from '../../../lib/store-push.js';
import {createStoreRun, EVERY_MS, FIRST_MS, SOON_MS, STEP_MS, stepId, storeLists, UNTRUSTED_MS} from '../../../lib/store-run.js';

const ON = {JOBADABRA_SERVER_STORE: '1'};
function rig({env = ON, demo = false, agreed = true, answer = {ok: true}} = {}) {
  const did = [], clock = {at: 1_000_000}, mine = {};
  const storage = {settings: () => mine, saveSettings: patch => Object.assign(mine, patch)};
  const parts = {agreed: () => agreed, readTables: async () => { did.push('tables'); return {applications: [], matches: []}; }, pushStore: async () => { did.push('push'); return answer; }};
  const run = createStoreRun(storage, {env, demo, now: () => clock.at, log: () => {}, parts, lists: async () => { did.push('lists'); return null; }});
  return {did, clock, run};
}

test('without the switch, without the yes, or in the demo, nothing is read or sent', async () => {
  for (const given of [{env: {JOBADABRA_SERVER_STORE: '0'}}, {agreed: false}, {demo: true}]) {
    const w = rig(given);
    await w.run.run();
    assert.deepEqual(w.did, [], JSON.stringify(given));
  }
});

test('a minute after the start, then every quarter of an hour; nothing with the switch off', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
  const on = rig(), off = rig({env: {JOBADABRA_SERVER_STORE: '0'}});
  on.run.start();
  off.run.start();
  t.mock.timers.tick(FIRST_MS);
  await new Promise(done => setImmediate(done));
  assert.deepEqual([on.did, off.did], [['tables', 'lists', 'push'], []]);
  t.mock.timers.tick(EVERY_MS);
  await new Promise(done => setImmediate(done));
  assert.equal(on.did.filter(one => one === 'push').length, 2);
});

test('while the data is being moved nothing is read or sent: our site refuses it, and the read of Notion runs beside the move', async () => {
  const w = rig();
  let finish;
  const move = oneAtATime(() => new Promise(done => { finish = done; }));
  await w.run.run();
  assert.deepEqual(w.did, []);
  finish();
  await move;
  await w.run.run();
  assert.deepEqual(w.did, ['tables', 'lists', 'push']);
});

test('a round the move skipped goes soon after it, not at the next quarter-hour', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const w = rig(), tick = async () => { t.mock.timers.tick(SOON_MS); await new Promise(done => setImmediate(done)); };
  let finish;
  const move = oneAtATime(() => new Promise(done => { finish = done; }));
  await w.run.run();
  await tick();
  assert.deepEqual(w.did, []);
  finish();
  await move;
  await tick();
  assert.deepEqual(w.did, ['tables', 'lists', 'push']);
});

test('a computer the site does not trust yet waits for hours', async () => {
  const w = rig({answer: {ok: false, reason: 'not trusted'}});
  await w.run.run();
  w.clock.at += EVERY_MS;
  await w.run.run();
  assert.equal(w.did.filter(one => one === 'push').length, 1);
  w.clock.at += UNTRUSTED_MS;
  await w.run.run();
  assert.equal(w.did.filter(one => one === 'push').length, 2);
});

test('every row the phone shows arrives in the copy, each Applying row with its job\'s key, also after a re-sort', () => {
  const focus = [{kind: 'reply', headline: 'Reply to Ann', place: 'up_next', page_id: 'p1'}, {kind: 'follow_up', headline: 'Follow up', place: 'up_next', job_url: 'https://jobs.example/1'},
    {kind: 'follow_up', headline: 'Follow up again', place: 'up_next', job_url: 'https://jobs.example/1'}, {kind: 'offer', headline: 'Answer the offer', place: 'up_next'}];
  const applying = [{id: 'a1', url: 'https://jobs.example/1', stage: 'ready'}, {id: 'old', url: 'https://jobs.example/old', stage: 'sent', sentAt: '2026-01-01'}, {id: 'a2', url: 'https://jobs.example/2', stage: 'needs'}];
  const arrived = rows => {
    const copy = phoneLists({focus: rows, applying, now: Date.parse('2026-12-31T10:00:00Z')});
    const lists = storeLists(copy, rows, applying), jobs = {applications: [1, 2].map(n => ({id: `r${n}`, url: `https://jobs.example/${n}`, url_key: `jobs.example/${n}`}))};
    const records = recordsOf(jobs, lists);
    assert.equal(leftOut(records, lists), 0);
    assert.deepEqual(['a1', 'a2'].map(id => records.get(`lists/applying:${id}`).data.urlKey), ['jobs.example/1', 'jobs.example/2']);
    for (const name of ['focus', 'applying']) assert.equal([...records.keys()].filter(key => key.startsWith(`lists/${name}:`)).length, copy[name].length, name);
    return [...records.keys()].sort();
  };
  assert.deepEqual(arrived(focus), arrived([focus[3], focus[1], focus[0], focus[2]]));
  assert.equal(stepId(focus[0]), stepId({...focus[0], headline: 'Reply to Ann today'}));
});

test('when the copy was last up to date: kept after a round that ended well, with nothing to send too; gone without the yes', async () => {
  const w = rig();
  await w.run.run();
  assert.deepEqual(w.run.state(), {stopped: null, copiedAt: new Date(w.clock.at).toISOString()});
  const failed = rig({answer: {ok: false, reason: 'not trusted'}});
  await failed.run.run();
  assert.deepEqual(failed.run.state(), {stopped: 'not trusted', copiedAt: null});
  const second = rig({answer: {ok: false, reason: 'taken'}});   // another computer's copy
  await second.run.run();
  assert.deepEqual(second.run.state(), {stopped: 'taken', copiedAt: null});
  const held = rig({answer: {ok: true, sent: 1, held: 'many gone'}});   // the rest went, the deletes wait
  await held.run.run();
  assert.deepEqual(held.run.state(), {stopped: 'many gone', copiedAt: new Date(held.clock.at).toISOString()});
  assert.deepEqual(rig({agreed: false}).run.state(), {stopped: null, copiedAt: null});
});

test('jobs that could not be read do not move the date the copy was last up to date', async () => {
  const mine = {storeCopiedAt: '2026-12-30T10:00:00.000Z'};
  const storage = {settings: () => mine, saveSettings: patch => Object.assign(mine, patch)};
  const parts = {agreed: () => true, readTables: async () => { throw new Error('busy'); }, pushStore: async () => ({ok: true, sent: 0})};
  const run = createStoreRun(storage, {env: ON, log: () => {}, parts, lists: async () => null});
  await run.run();
  assert.equal(run.state().copiedAt, '2026-12-30T10:00:00.000Z');
});

test('the words changed: nothing is sent until a new yes, and the card still says when the copy was made', async () => {
  const mine = {storeCopiedAt: '2026-12-31T10:00:00.000Z', storeStopped: 'taken'}, storage = {settings: () => mine, saveSettings: patch => Object.assign(mine, patch)};
  let there = true;
  const run = createStoreRun(storage, {env: ON, log: () => {}, parts: {agreed: () => false, copyKept: () => there, readTables: async () => assert.fail('nothing is read')}});
  await run.run();
  assert.deepEqual(run.state(), {stopped: null, copiedAt: '2026-12-31T10:00:00.000Z'});
  there = false;
  await run.run();
  assert.deepEqual([run.state().copiedAt, mine.storeCopiedAt], [null, null]);
});

test('changes are sent once, after a quiet moment; the same value again asks for nothing; a refusal still waits', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  const w = rig(), pushes = () => w.did.filter(step => step === 'push').length;
  for (const jobs of [[1], [1, 2], [1, 2, 3]]) { w.run.changed('jobs', jobs); t.mock.timers.tick(SOON_MS - 1); }
  await settle(); assert.equal(pushes(), 0);
  t.mock.timers.tick(1); await settle(); assert.equal(pushes(), 1);
  w.run.changed('jobs', [1, 2, 3]); t.mock.timers.tick(SOON_MS); await settle(); assert.equal(pushes(), 1);
  const refused = rig({answer: {ok: false, reason: 'taken'}});
  await refused.run.run();
  refused.run.changed('jobs', [1]); t.mock.timers.tick(SOON_MS); await settle();
  assert.equal(refused.did.filter(step => step === 'push').length, 1);
});

test('an application\'s new step goes at once, once, and a change that can wait goes with it', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  const w = rig(), pushes = () => w.did.filter(step => step === 'push').length;
  w.run.changed('applying', [{id: 'a', stage: 'filling'}]); t.mock.timers.tick(SOON_MS); await settle();
  const before = pushes();
  w.run.changed('applying', [{id: 'a', stage: 'filling', line: '3 of 9'}]); t.mock.timers.tick(STEP_MS); await settle();
  assert.equal(pushes(), before, 'progress within a step waits');
  w.run.changed('applying', [{id: 'a', stage: 'needs', section: 'answer'}]);
  w.run.changed('jobs', [1]);
  t.mock.timers.tick(STEP_MS); await settle();
  assert.equal(pushes(), before + 1);
  t.mock.timers.tick(SOON_MS); await settle();
  assert.equal(pushes(), before + 1, 'no second round for what that one took');
});

test('a change made while a push runs is sent after it, never beside it', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  let release, live = 0, most = 0, pushes = 0;
  const storage = {settings: () => ({}), saveSettings: () => {}};
  const parts = {agreed: () => true, readTables: async () => ({applications: [], matches: []}), pushStore: async () => { pushes++; most = Math.max(most, ++live); if (pushes === 1) await new Promise(done => { release = done; }); live--; return {ok: true, sent: 1}; }};
  const run = createStoreRun(storage, {env: ON, log: () => {}, parts, lists: async () => null});
  const first = run.run(); await settle();
  run.changed('focus', [1]); t.mock.timers.tick(SOON_MS); await settle();
  assert.equal(pushes, 1);
  release(); await first; await settle();
  assert.deepEqual([pushes, most], [2, 1]);
});

test('the lists go only with the link keys of their rows: without them nothing is taken off the phone', async () => {
  const storage = {settings: () => ({}), saveSettings: () => {}}, got = [];
  const rows = [{id: 'a', step: 'ready', url: 'https://x.example/1?utm_source=a'}];
  const lists = async () => ({copy: {focus: [], applying: [{id: 'a', step: 'ready'}], made: '2026-12-31T10:00:00.000Z', language: 'en'}, focus: [], applying: rows.map(row => ({...row, section: 'ready'}))});
  let answer = async (_, urls) => Object.fromEntries(urls.map(url => [url, 'key']));
  const parts = {agreed: () => true, readTables: async () => ({applications: [], matches: []}), readLinks: (...args) => answer(...args), pushStore: async (_, what) => { got.push(what.lists && Object.values(what.lists.links)); return {ok: true}; }};
  const run = createStoreRun(storage, {env: ON, log: () => {}, parts, lists});
  await run.run();
  answer = async () => { throw new Error('engine'); };
  await run.run();
  assert.equal(got[1], undefined);
  assert.ok(got[0]);
});

test('a new yes ends the long wait after a refusal', async () => {
  let at = 'first', pushes = 0;
  const storage = {settings: () => ({storeConsent: {yes: {at}}}), saveSettings: () => {}};
  const run = createStoreRun(storage, {env: ON, log: () => {}, lists: async () => null, parts: {agreed: () => true, readTables: async () => ({}), pushStore: async () => { pushes++; return {ok: false, reason: 'restarted'}; }}});
  await run.run(); await run.run();
  assert.equal(pushes, 1);
  at = 'second'; await run.run();
  assert.equal(pushes, 2);
});

// Why (1 Jan 2027, switch-on rehearsal): Settings kept saying "Nothing is copied yet." after the copy had arrived, since nothing told the window a round had ended.
test('the window is told when what the card shows changes, and not when nothing did', async () => {
  const mine = {}, told = [], clock = {at: 1_000_000};
  const storage = {settings: () => mine, saveSettings: patch => Object.assign(mine, patch)};
  const parts = {agreed: () => true, copyKept: () => true, readTables: async () => undefined, pushStore: async () => ({ok: true})};
  const withJobs = createStoreRun(storage, {env: ON, now: () => clock.at, log: () => {}, told: () => told.push(mine.storeCopiedAt), parts: {...parts, readTables: async () => ({applications: [], matches: []})}, lists: async () => null});
  await withJobs.run();
  assert.equal(told.length, 1);
  const unread = createStoreRun(storage, {env: ON, now: () => clock.at, log: () => {}, told: () => told.push('again'), parts, lists: async () => null});
  await unread.run();   // the jobs were not read: nothing new to say
  assert.equal(told.length, 1);
});

test('the first round says it is reading, then how much of the push is sent, and nothing once it ends', async () => {
  const seen = [], mine = {};
  const storage = {settings: () => mine, saveSettings: patch => Object.assign(mine, patch), readText: () => '', writeText: () => {}};
  const run = createStoreRun(storage, {env: {JOBADABRA_SERVER_STORE: '1'}, log: () => {}, lists: async () => null, moved: () => seen.push(run.state().progress || null),
    parts: {agreed: () => true, copyKept: () => false, readTables: async () => ({applications: [], matches: []}), readLinks: async () => ({}), pushStore: async (_, {onProgress}) => { onProgress({sent: 200, total: 400}); return {ok: true, sent: 400}; }}});
  await run.run();
  assert.deepEqual(seen, [{step: 'reading'}, {step: 'sending', sent: 200, total: 400}, null]);
  assert.equal(run.state().progress, undefined);
});
