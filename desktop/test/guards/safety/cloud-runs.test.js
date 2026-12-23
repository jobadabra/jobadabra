// Guard: safety — a scheduled run handed to our servers when the computer leaves (lib/cloud-runs.js; owner, 13 Dec 2026): without this one job could be applied to twice (by the server and by this computer), an application that was
// sent could be forgotten, or application data could leave without the person's yes. The store is the real one; the site is a stand-in with the real one's rule (a run taken back never runs). Made-up people and jobs only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {liveButtons, liveCard} from '../../../renderer/live-card.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {createCloudSide} from '../../../lib/background-apply-cloud.js';
import {eraseKeepingResults} from '../../../lib/cloud-runs-wire.js';
import {FILLED, NEEDS, START_AFTER_MS, createCloudRuns, reasonOf, runName, whyOf} from '../../../lib/cloud-runs.js';

const T0 = new Date(2026, 11, 14, 8, 0).getTime(), SLOT = new Date(2026, 11, 14, 9, 0).getTime(), HOUR = 3600000;
const AUTO = {mode: 'auto', chosenAt: '2026-12-01T10:00:00Z', autoConfirmedAt: '2026-12-01T10:00:01Z', auto: {waitMin: 0}};
const url = n => `https://jobs.example.test/${n}`, job = n => ({code: `J${n}`, url: url(n), title: `Role ${n}`, company: 'Birch'});
const copy = value => JSON.parse(JSON.stringify(value));

// The site's side of a run (jobadabra-web api/ready-scheduled.js). `net`: 'ok', 'lost' (the request never arrives), 'late' (it arrived, its answer did not).
function fakeSite(clock) {
  const site = {net: 'ok', runs: new Map(), attempts: [], stopped: [], refuse: null, posts: []};
  const key = ({task, run}) => `${task} ${run}`;
  const answered = value => (site.net === 'ok' ? value : {ok: false, error: 'offline'});
  site.arrive = batch => { if (!site.runs.has(key(batch))) site.runs.set(key(batch), {run: batch.run, task: batch.task, state: 'queued', at: new Date(clock()).toISOString(), jobs: batch.jobs.map(each => ({job: each.id, state: 'queued', wall: '', at: '', left: 0, human: false}))}); return {ok: true, state: site.runs.get(key(batch)).state}; };
  site.start = (task, done = []) => { for (const row of site.runs.values()) if (row.task === task && row.state === 'queued') { row.state = 'running'; site.worked = [...(site.worked || []), ...row.jobs.map(each => each.job)]; row.jobs.forEach((each, at) => { each.state = done[at] || 'filling'; }); return row; } return null; };
  site.api = {
    runSend: async (_s, batch) => { site.posts.push(copy(batch)); if (site.refuse) return site.refuse; if (site.net === 'lost') return {ok: false, error: 'offline'}; return answered(site.arrive(batch)); },
    runTakeBack: async (_s, given) => {
      if (site.net === 'lost') return {ok: false, error: 'offline'};
      const row = site.runs.get(key(given));
      if (!row) site.runs.set(key(given), {...given, state: 'deleted', at: new Date(clock()).toISOString(), jobs: []});
      else if (row.state === 'queued') Object.assign(row, {state: 'deleted', jobs: []});
      return answered({ok: true, held: !!row && row.jobs.length > 0 && row.state !== 'deleted'});
    },
    runsRead: async () => answered({ok: true, runs: copy([...site.runs.values()].filter(row => row.jobs.length)), attempts: copy(site.attempts)}),
    stop: async (_s, code) => {
      if (site.net === 'lost') return {ok: false, error: 'offline'};
      site.stopped.push(code);
      if (!site.strict) return {ok: true};   // strict: jobadabra-web api/ready-line.js stop(): by the job's code alone, whatever run holds it live; 404 when none does
      const live = [...site.runs.values()].filter(row => ['queued', 'running'].includes(row.state) && row.jobs.some(each => each.job === code));
      for (const row of live) row.jobs = row.jobs.filter(each => each.job !== code);
      return live.length ? {ok: true} : {ok: false, status: 404};
    },
    handoff: async (_s, code) => answered({ok: true, url: url(code), snapshot: {fields: []}}),
  };
  return site;
}

function rig({keeper = null, allowed = true, jobs = {apply: [job(1), job(2)], ready: [job(3)]}, settings = {}, attachments = {}} = {}) {
  let id = 0;
  const r = {now: T0, allowed, jobs, settings, next: {apply: SLOT, ready: SLOT}, applied: [], used: [], again: [], mails: [], reports: [], began: [], told: [], storeDown: false};
  const apps = new Map(), sections = new Map(), events = [];
  for (const each of Object.values(jobs).flat()) { apps.set(each.url, {id: `job-${each.code}`, url: each.url, stage: 'Kit ready', company: 'Birch'}); sections.set(`job-${each.code}:📝 Application kit`, '```json\n{"eligible":true,"answers":[]}\n```'); }
  const call = async (_s, entity, method, args) => {
    if (r.storeDown) throw new Error('store down');
    if (entity === 'applications' && method === 'get') return apps.get(args.url) || null;
    if (entity === 'applications' && method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(event => !args.kind || event.kind === args.kind);
    if (entity === 'events' && method === 'add') { const row = {...args, id: `e${++id}`}; events.push(row); return row; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  r.store = createBackgroundApplyStore({}, {call, now: () => r.now, realNow: () => r.now, uuid: () => `attempt-${++id}`});
  r.records = new Map();
  const terminals = {list: () => [...r.records.values()], byUrl: at => [...r.records.values()].find(each => each.url === at) || null, remove: session => r.records.delete(session), report: () => {}, startForm: given => { const item = {...given, startedAt: new Date(r.now).toISOString()}; r.records.set(given.id, item); return item; }};
  const cache = (item, state) => { item.background = {mode: state.mode, state: state.state, reason: state.reason || ''}; };
  const side = createCloudSide({keeper, store: r.store, terminals, serial: work => work(), cache, itemFor: session => r.records.get(session) || null, closeSession: async () => true, notify: (...given) => r.told.push(given), tellAway: () => {}, applied: () => ({add: row => r.mails.push(row.title)}), log: () => {}, now: () => r.now});
  r.site = fakeSite(() => r.now);
  const storage = {settings: () => copy(r.settings), saveSettings: patch => { r.settings = {...r.settings, ...copy(patch)}; }};
  // A new `open` is a new start of the app on the same store, settings and Applying list: what a crash leaves.
  r.open = () => { r.runs = createCloudRuns({storage, allowed: () => r.allowed, side, site: r.site.api, now: () => r.now, uuid: () => `s${++id}`, config: mode => ({...AUTO, mode}), stamp: async each => ({item: {session: each.session, mode: 'auto'}}),
    schedule: {next: kind => r.next[kind] ?? null, pick: async (kind, {except, onWait}) => { for (const each of r.waits?.[kind] || []) onWait(each); return (r.jobs[kind] || []).filter(each => !except.has(each.url) && !terminals.byUrl(each.url)); }, used: (kind, _slot, urls) => r.used.push([kind, ...urls]), again: urls => r.again.push(...urls)},
    build: async list => ({batch: {jobs: list.map(each => ({id: each.code, url: each.url, cv: attachments[each.code]}))}}), report: {expect: (kind, list) => { r.reports.push([kind, list.length]); return 1; }, began: (_run, urls, how) => { r.began.push([urls.length, how]); }}, markApplied: async at => { r.applied.push(at); }}); return r.runs; };
  r.open();
  r.state = async n => (await r.store.read(url(n)))?.state || '';
  return r;
}

test('without the yes nothing leaves: no batch, no book, no application', async () => {
  const r = rig({allowed: false});
  assert.equal(await r.runs.leave('lock'), 0);
  assert.deepEqual([r.site.posts.length, r.records.size, r.settings.cloudRuns], [0, 0, undefined]);
});

test('the next run of both schedules goes, Apply for me first, each job in one of them; this computer may not press a job that is out', async () => {
  const r = rig({jobs: {apply: [job(1)], ready: [job(1), job(3)]}});
  assert.equal(await r.runs.leave('lock'), 2);
  assert.deepEqual(r.site.posts.map(batch => [batch.task, batch.run, batch.jobs.map(each => each.id)]), [['auto', runName(SLOT), ['J1']], ['fill', runName(SLOT), ['J3']]]);
  assert.equal(Date.parse(r.site.posts[0].fillAt), SLOT + START_AFTER_MS);
  assert.equal(await r.state(1), 'cloud');
  assert.equal((await r.store.claim(url(1), [...r.records.keys()][0], 'mac', AUTO)).ok, false, 'the hidden browser cannot take it');
  assert.equal(r.runs.elsewhere('apply', SLOT), true);
  assert.equal(await r.runs.leave('sleep'), 0, 'a second hook of the same departure sends nothing more');
});

test('back before the time: the server gives the runs up, and they are this computer\'s again, whole', async () => {
  const r = rig();
  await r.runs.leave('lock');
  await r.runs.back({all: true});
  assert.equal(r.site.start('auto'), null, 'nothing is left to start there');
  assert.deepEqual([r.records.size, await r.state(1), r.runs.elsewhere('apply', SLOT), r.used], [0, 'needs_user_handoff', false, []]);
  r.now += 60000;
  assert.equal(await r.runs.leave('lock'), 3, 'the next lock hands the same jobs over again');
  assert.equal(r.site.posts.at(-1).run, runName(SLOT, 1), 'under a new name: the site never runs a name it gave back');
});

test('crash right after the hand-over: the next start finds the run in its book and asks before anything runs here', async () => {
  const r = rig();
  await r.runs.leave('quit');
  r.site.start('auto');
  r.now = SLOT + HOUR;
  r.open();
  assert.equal(r.runs.elsewhere('apply', SLOT), true, 'known before the first answer');
  await r.runs.back({all: true});
  assert.equal(r.used[0][0], 'apply');
  assert.equal(await r.state(1), 'cloud', 'the server does it, this computer never');
});

test('quit during sending: the request never left, so the run comes back; a job half-marked by the crash is free again', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  r.site.net = 'lost';
  await r.runs.leave('quit');
  r.records.clear();   // the crash came between the store and the Applying list
  assert.equal(await r.state(1), 'cloud');
  r.open();
  r.site.net = 'ok';
  await r.runs.back({all: true});
  assert.equal(r.runs.elsewhere('apply', SLOT), false);
  assert.equal(await r.state(1), 'needs_user_handoff');
  assert.equal((await r.store.queue(url(1), 'later', 'auto', AUTO)).session, 'later', 'it can be applied to again');
});

test('no answer: this computer does not run it, keeps asking, and never guesses', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  await r.runs.leave('lock');
  r.site.net = 'lost';
  r.now = SLOT + 60000;
  for (let n = 0; n < 5; n++) { await r.runs.back({all: true}); r.now += 60000; }
  assert.deepEqual([r.runs.elsewhere('apply', SLOT), await r.state(1)], [true, 'cloud']);
  r.site.net = 'ok';
  await r.runs.back();
  assert.equal(r.runs.elsewhere('apply', SLOT), false, 'the answer frees it');
});

test('the answer to the hand-over was lost and the run started: the server has it, one press only', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  r.site.net = 'late';
  await r.runs.leave('lock');
  r.site.start('auto', ['submitted']).state = 'finished';
  r.site.attempts.push({job: 'J1', at: new Date(SLOT).toISOString(), state: 'submitted'});
  r.site.net = 'ok'; r.now = SLOT + HOUR;
  await r.runs.back({all: true});
  assert.deepEqual([await r.state(1), r.applied, r.mails, r.settings.cloudRuns.entries], ['receipt_confirmed', [url(1)], ['Role 1'], []]);
});

test('a hand-over that arrives after the computer took the run back is never run', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  r.site.net = 'lost';
  await r.runs.leave('lock');
  r.site.net = 'ok';
  await r.runs.back({all: true});
  assert.equal(r.site.arrive(r.site.posts[0]).state, 'deleted', 'the late request finds the run closed');
  assert.equal(r.site.start('auto'), null);
});

test('a press with no known outcome is "check whether it went through", never a new try; a job not pressed is the person\'s', async () => {
  const r = rig();
  await r.runs.leave('lock');
  const row = r.site.start('auto');
  r.site.attempts.push({job: 'J1', at: new Date(SLOT - 48 * HOUR).toISOString(), state: 'unknown'});   // this computer's clock is two days ahead: the press still counts
  r.now = SLOT + HOUR;
  await r.runs.back({all: true});
  assert.equal(await r.state(1), 'cloud', 'the run still goes on: its answer may come');
  row.state = 'finished';
  await r.runs.back();
  const [one, two] = [await r.store.read(url(1)), await r.store.read(url(2))];
  assert.deepEqual([one.reason, two.reason, r.applied], ['submission_outcome_unknown', NEEDS, []]);
});

test('a result that could not be written is still owed', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  await r.runs.leave('lock');
  r.site.start('auto').state = 'finished';
  r.site.attempts.push({job: 'J1', at: new Date(SLOT).toISOString(), state: 'submitted'});
  r.now = SLOT + HOUR; r.storeDown = true;
  await r.runs.back({all: true});
  assert.equal(r.settings.cloudRuns.entries[0].jobs.length, 1);
  r.storeDown = false;
  await r.runs.back();
  assert.deepEqual([await r.state(1), r.applied], ['receipt_confirmed', [url(1)]]);
});

test('the site\'s own refusal puts every job back; a server error does not (it may have the run)', async () => {
  const refused = rig({jobs: {apply: [job(1)]}});
  refused.site.refuse = {ok: false, status: 402, error: 'no credit'};
  await refused.runs.leave('lock');
  assert.deepEqual([refused.records.size, refused.runs.elsewhere('apply', SLOT)], [0, false]);
  const broken = rig({jobs: {apply: [job(1)]}});
  broken.site.refuse = {ok: false, status: 500, error: 'broken'};
  await broken.runs.leave('lock');
  assert.deepEqual([await broken.state(1), broken.runs.elsewhere('apply', SLOT)], ['cloud', true]);
});

test('the person\'s Stop reaches the server, and a press that crossed it is still told', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  await r.runs.leave('lock');
  const session = [...r.records.keys()][0];
  r.site.start('auto').state = 'finished';
  await r.store.handoff(url(1), session, '', 'stopped');
  assert.equal(await r.runs.stopFor(session), true);
  assert.deepEqual(r.site.stopped, ['J1']);
  r.site.attempts.push({job: 'J1', at: new Date(SLOT).toISOString(), state: 'submitted'});
  r.now = SLOT + HOUR;
  await r.runs.back({all: true});
  assert.deepEqual([await r.state(1), r.applied], ['receipt_confirmed', [url(1)]]);
});

test('forms filled for Ready to send come back as the person\'s, complete or stopped; after 24 hours they leave the list and may be filled again', async () => {
  const r = rig({jobs: {ready: [job(3), job(4), job(5)]}});
  await r.runs.leave('lock');
  assert.equal(r.records.size, 0, 'nothing in Applying while nobody knows how it ends');
  r.now = SLOT;
  const row = r.site.start('fill', ['prepared', 'partial', 'failed']);
  row.state = 'finished';
  for (const each of row.jobs) each.at = new Date(SLOT + 20 * 60000).toISOString();
  row.jobs[1].left = 2;
  r.now = SLOT + HOUR;
  await r.runs.back({all: true});
  assert.deepEqual([...r.records.values()].map(each => [each.url, each.background.reason]), [[url(3), FILLED], [url(4), NEEDS]]);
  const [full, part] = [...r.records.values()].map(each => each.background.server);
  assert.deepEqual([full.endedAt, full.until, full.why], [SLOT + 20 * 60000, T0 + 24 * HOUR, ''], 'the server\'s own time, and the hour its copy is deleted');
  assert.deepEqual([part.why, part.left], ['answer', 2]);
  assert.deepEqual([r.again, r.reports], [[url(5)], [['ready', 2]]]);
  const [first, second] = [...r.records.keys()];
  assert.equal((await r.runs.handoff(first)).ok, true, 'Open in my browser gets the filled form');
  r.records.get(second).background.reason = 'opened_in_browser';   // the person took this one
  r.now = T0 + 25 * HOUR;
  await r.runs.back();
  assert.deepEqual([[...r.records.keys()], r.settings.cloudRuns.entries], [[second], []]);
  assert.ok(r.again.includes(url(3)));
});

test('A118: a filled form\'s page is kept here; its card outlives our copy, and a run that may press is never kept', async () => {
  const kept = new Map();
  const keeper = {keepServed: (session, at, handoff) => !!kept.set(session, {at, handoff}), has: session => kept.has(session)};
  const r = rig({keeper, jobs: {apply: [job(1)], ready: [job(3), job(4)]}});
  await r.runs.leave('lock');
  r.now = SLOT;
  for (const task of ['auto', 'fill']) { const row = r.site.start(task, task === 'fill' ? ['prepared', 'prepared'] : []); if (task === 'fill') { row.state = 'finished'; for (const each of row.jobs) each.at = new Date(SLOT).toISOString(); } }
  r.now = SLOT + HOUR;
  await r.runs.back({all: true});
  const filled = [...r.records.values()].filter(each => each.background.reason === FILLED);
  assert.deepEqual([[...kept.values()].map(each => each.at), filled.map(each => each.background.server.saved)], [[url(3), url(4)], [true, true]], 'never the job of the run that sends by itself');
  kept.delete(filled[1].id);   // its copy went (30 days, or the person ended it)
  r.now = T0 + 25 * HOUR;
  await r.runs.back();
  assert.deepEqual([filled.map(each => r.records.has(each.id)), r.settings.cloudRuns.entries.filter(entry => entry.state === 'filled').map(entry => entry.jobs.map(each => each.url))], [[true, false], [[url(3)]]]);
  assert.ok(r.again.includes(url(4)) && !r.again.includes(url(3)));
  kept.delete(filled[0].id);
  await r.runs.back();
  assert.deepEqual([r.records.has(filled[0].id), r.settings.cloudRuns.entries.filter(entry => entry.state === 'filled')], [false, []]);
});

test('home after two days: the copy our server still has comes back and may then be deleted; a Cancel deletes the other one', async () => {
  const kept = new Map(), told = [], open = {ok: true, form: {held: true}, press: {state: 'idle'}};
  const keeper = {keepServed: (session, at) => !!kept.set(session, at), has: session => kept.has(session), savedAt: session => (kept.has(session) ? 5 : 0)};
  const r = rig({keeper, jobs: {apply: [], ready: [job(3), job(4)]}});
  let form = open;
  Object.assign(r.site.api, {heldFormsOn: () => true, heldForm: async () => form, heldDone: async (_s, code, done) => { told.push(`${code} ${done}`); return {ok: true}; }});
  await r.runs.leave('lock');
  r.now = SLOT;
  const row = r.site.start('fill', ['prepared', 'prepared']);
  row.state = 'finished';
  for (const each of row.jobs) each.at = new Date(SLOT).toISOString();
  r.now = T0 + 48 * HOUR;
  await r.runs.back({all: true});
  assert.deepEqual([[...kept.values()], told], [[url(3), url(4)], []], 'saved here, and nothing told while the site still holds it');
  form = {ok: true, form: {held: false, ended: 'hold_over', copyUntil: T0 + 192 * HOUR}, press: {state: 'idle'}};
  const [, second] = [...r.records.keys()];
  await r.store.handoff(url(4), second, '', 'cancelled');   // the controller's Cancel: the store, then the row leaves
  r.records.delete(second);
  await r.runs.back({all: true});
  assert.deepEqual(told.sort(), ['J3 kept', 'J4 cancelled']);
  await r.runs.back({all: true});
  assert.equal(told.length, 2);
});

test('turning it off: results first; what cannot be asked is counted, kept, and written when the site answers again', async () => {
  const r = rig({jobs: {apply: [job(1), job(2)]}});
  await r.runs.leave('lock');
  const row = r.site.start('auto', ['submitted', 'filling']);
  r.site.attempts.push({job: 'J1', at: new Date(SLOT).toISOString(), state: 'submitted'});
  r.now = SLOT + HOUR;
  await r.runs.beforeDelete();
  assert.equal(await r.state(1), 'receipt_confirmed', 'told before the deletion');
  Object.assign(row, {state: 'deleted', jobs: []});
  r.allowed = false; r.site.net = 'lost';
  assert.equal(await r.runs.afterDelete({J9: {url: url(9), session: 's-queue', at: T0}}), 2, 'one of the run, one of the queue');
  r.site.net = 'ok';
  r.site.attempts.push({job: 'J2', at: new Date(SLOT).toISOString(), state: 'submitted'}, {job: 'J9', at: new Date(SLOT).toISOString(), state: 'submitted'});
  await r.runs.back();
  assert.deepEqual([r.applied, r.settings.cloudRuns.entries], [[url(1), url(2), url(9)], []], 'Applied even when its application left the list');
});

test('a deletion: the results are asked for before and after it; one that failed forgets nothing', async () => {
  const order = [], settings = {cloudAuto: {sent: {J9: {url: url(9)}}, started: true}};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch)};
  const runs = {beforeDelete: async () => order.push('before'), afterDelete: async sent => { order.push(`after ${Object.keys(sent)}`); return 1; }}, auto = {takeBack: async () => order.push('queue')};
  assert.equal((await eraseKeepingResults(storage, runs, async () => { order.push('deletion'); return {ok: false, error: 'offline'}; }, auto)).ok, false);
  assert.deepEqual([order, settings.cloudAuto.started], [['queue', 'before', 'deletion'], true]);
  order.length = 0;
  assert.deepEqual(await eraseKeepingResults(storage, runs, async () => { order.push('deletion'); return {ok: true}; }, auto), {ok: true, unchecked: 1});
  assert.deepEqual([order, settings.cloudAuto], [['queue', 'before', 'deletion', 'after J9'], {sent: {}, started: false}]);
});

test('only a form the server filled completely, with no robot check on it, is ready to submit; each stop it names has the app\'s own word', () => {
  assert.deepEqual([{state: 'prepared', human: false}, {state: 'prepared', human: true}, {state: 'prepared'}, {state: 'partial', human: false}, {state: 'failed'}].map(reasonOf), [FILLED, NEEDS, NEEDS, NEEDS, undefined]);
  assert.deepEqual([{state: 'prepared', human: true}, {wall: 'bot_check'}, {state: 'wall', wall: 'account'}, {state: 'partial', left: 2}, {state: 'not_submitted', wall: 'some_new_code'}, undefined].map(whyOf), ['check', 'check', 'signin', 'answer', '', '']);
});

test('Cancel while the server has it: the Stop is told again until it arrives, and a press that already happened brings the application back', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  await r.runs.leave('lock');
  const session = [...r.records.keys()][0];
  r.site.start('auto').state = 'finished';
  await r.store.handoff(url(1), session, '', 'cancelled');   // the controller's Cancel: the store, the Stop, then the row leaves
  r.site.net = 'lost';
  await r.runs.stopFor(session);
  r.records.delete(session);
  r.site.net = 'ok';
  r.site.attempts.push({job: 'J1', at: new Date(SLOT).toISOString(), state: 'unknown'});
  r.now = SLOT + HOUR;
  await r.runs.back({all: true});
  assert.deepEqual(r.site.stopped, ['J1']);
  assert.equal(r.records.get(session)?.background.reason, 'submission_outcome_unknown', '"check whether it went through" has its place again');
});

// Seen in the app (13 Dec 2026): the site answered 402 'pro' when the app quit, only the log said so, and the person found nothing done.
test('a run refused when the app closes is kept for the next start, with the reason; a session that goes on forgets it, and a lost connection is no refusal', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  r.site.refuse = {ok: false, status: 402, code: 'pro', error: 'Pro only'};
  await r.runs.leave('the app quits');
  assert.deepEqual(r.settings.cloudRunRefused, {kind: 'apply', code: 'pro', slot: SLOT});
  await r.runs.back({all: true});
  assert.equal(r.settings.cloudRunRefused, null, 'the screen was only locked: this computer does the run itself');
  const next = rig({jobs: {apply: [job(1)]}});
  next.settings.cloudRunRefused = {kind: 'apply', code: 'pro', slot: SLOT};
  await next.runs.back({all: true});
  assert.equal(next.settings.cloudRunRefused.code, 'pro', 'another session: the window says it first');
  const lost = rig({jobs: {apply: [job(1)]}});
  lost.site.net = 'lost';
  await lost.runs.leave('the app quits');
  assert.equal(lost.settings.cloudRunRefused, undefined);
});

test('jobs left here for want of a tailored CV are counted in the run and told to its report; when all of them wait, the server gets no run and this computer keeps it', async () => {
  const r = rig({jobs: {apply: [job(1)], ready: [job(3)]}});
  r.waits = {apply: [job(4), job(5)]};
  await r.runs.leave('lock');
  assert.deepEqual(r.settings.cloudRuns.entries.map(entry => [entry.kind, entry.waits]), [['apply', 2], ['ready', undefined]]);
  assert.ok(!JSON.stringify(r.site.posts).includes('waits') && !JSON.stringify(r.site.posts).includes('J4'), 'nothing about them leaves');
  r.site.start('auto'); r.now = SLOT + START_AFTER_MS + 60000; await r.runs.back();
  assert.deepEqual(r.began[0], [1, {server: true, waits: 2}]);
  const none = rig({jobs: {apply: [], ready: []}}); none.waits = {apply: [job(4)]};
  await none.runs.leave('lock');
  assert.deepEqual([none.site.posts, none.runs.elsewhere('apply', SLOT)], [[], false]);
});

test('a scheduled run takes the fitting jobs and leaves an oversized job here', async () => {
  const r = rig({jobs: {apply: [job(1), job(2)]}, attachments: {J1: Buffer.alloc(6_400_000).toString('base64')}});
  assert.equal(await r.runs.leave('quit'), 1);
  assert.deepEqual(r.site.posts[0].jobs.map(each => each.id), ['J2']);
  assert.equal(await r.state(1), '');
  assert.equal(await r.state(2), 'cloud');
});

// One job the person named (the ⋯ menu's two items; owner, 23 Dec 2026: "only named runs for this install").
const session = r => [...r.records.keys()][0];

test('a named fill-only run is one job, starts at once, and can never send; this computer leaves it alone meanwhile', async () => {
  const r = rig();
  assert.deepEqual(await r.runs.one(url(2), false, r.jobs.apply), {ok: true});
  const [batch] = r.site.posts;
  assert.deepEqual([r.site.posts.length, batch.task, batch.named, batch.jobs.map(each => each.id), Date.parse(batch.fillAt)], [1, 'fill', true, ['J2'], T0]);
  assert.ok(batch.run, 'a run name, so its result can be collected');
  assert.ok(!JSON.stringify(batch.jobs).includes('autoConfirmedAt'), 'no permit to send travels with a fill-only run');
  assert.deepEqual([await r.state(2), (await r.store.read(url(2))).mode], ['cloud', 'fill'], 'recorded here as a run that only fills');
  assert.equal((await r.store.claim(url(2), session(r), 'mac', AUTO)).ok, false, 'the hidden browser cannot fill it too');
  assert.equal((await r.store.reserve(url(2), session(r), 'mac', {answers: []}, AUTO)).submit, false, 'no press can be reserved for it');
  assert.deepEqual(await r.runs.one(url(1), false, r.jobs.apply), {ok: false, code: 'busy'}, 'one named run at a time');
  r.now += 60000;
  await r.runs.back({all: true});
  assert.equal(await r.state(2), 'cloud', 'the person being back does not take a run they just asked for');
  assert.equal(r.used.length, 0, 'no schedule of theirs is spent');
});

// A270 (seen live on 0.9.105, 23 Dec 2026): our server failed at a named job, the row said Continue, and nothing said that it had failed.
test('a named job that comes back is told once: filled, partly filled or nothing filled, each in a true and short sentence; a scheduled one has its report', async () => {
  const kept = new Set(), keeper = {keepServed: (session, _at, handoff) => !!handoff.snapshot.fields.length && !!kept.add(session), has: session => kept.has(session)};
  const some = {ok: true, url: url(2), snapshot: {fields: [{id: 'salary', value: '1'}]}}, none = {ok: true, url: url(2), snapshot: {fields: []}}, gone = {ok: false};
  for (const [state, page, title, tone, note, step] of [
    ['prepared', some, 'Filled on our servers. Only Send is left', 'good', /answers are saved on this computer/, 'fillAgain'],
    ['partial', some, 'Our servers stopped. This form needs you', 'warn', /answers are saved on this computer\. .*what is missing\.$/, 'fillAgain'],
    ['partial', gone, 'Our servers stopped. This form needs you', 'warn', /We keep this form until/, 'openBrowser'],
    ['partial', none, 'Our servers could not fill this form', 'warn', /^Nothing was filled\. Continue fills it on this computer/, 'fillAgain'],
    ['failed', gone, 'Our servers could not fill this form', 'warn', /^Nothing was filled\. Continue fills it on this computer/, 'fillAgain'],
    ['failed', some, 'Our servers stopped. This form needs you', 'warn', /answers are saved on this computer/, 'fillAgain']]) {
    const r = rig({keeper});
    r.site.api.handoff = async () => page;
    await r.runs.one(url(2), false, r.jobs.apply);
    const id = session(r);
    r.site.start('fill', [state]).state = 'finished';
    for (let look = 0; look < 3; look++) { r.now += 60000; await r.runs.back({all: true}); }
    const {background, title: role, company} = r.records.get(id), card = liveCard({...background, kept: kept.has(id)});
    assert.deepEqual(r.told, [[title, `${role} · ${company}`, {view: 'sessions', session: id}, tone]], `${state}: once, its card's title and the job`);
    assert.equal(card.title, title);
    assert.match(card.note, note, `${state}: the card says what is there`);
    assert.deepEqual(liveButtons(card).row, [step]);
  }
  const r = rig(); await r.runs.leave('quit'); r.now = SLOT + 60000;
  r.site.start('fill', ['partial']).state = 'finished'; await r.runs.back({all: true});
  assert.deepEqual([r.told, r.began.length], [[], 1]);
});

test('a named job our server never started is told once and is a plain job again; one the person stopped, or after their no, is not', async () => {
  const late = async before => { const r = rig(); await r.runs.one(url(2), false, r.jobs.apply); await before(r); r.now += HOUR; for (let look = 0; look < 3; look++) await r.runs.back({all: true}); return r; };
  const r = await late(async () => {});
  assert.deepEqual([r.records.size, r.told.map(each => [each[0], / · .*\. Open the job to try again\.$/.test(each[1]), each[2]])], [0, [['Our servers didn’t take this job', true, {view: 'jobs', job: 'J2'}]]]);
  assert.deepEqual((await late(each => each.runs.stopFor(session(each)))).told, []);
  assert.deepEqual((await late(async each => { each.allowed = false; })).told, []);
});

test('a named send carries its own confirmation, and Stop reaches our server', async () => {
  const r = rig();
  assert.deepEqual(await r.runs.one(url(1), true, r.jobs.apply), {ok: true});
  assert.deepEqual([r.site.posts[0].task, r.site.posts[0].named, r.site.posts[0].jobs.length], ['auto', true, 1]);
  assert.equal(await r.runs.stopFor(session(r)), true);
  assert.deepEqual(r.site.stopped, ['J1']);
});

test('only named runs for this install: nothing goes by itself at lock or quit', async () => {
  const r = rig({settings: {cloudOnly: true}});
  assert.equal(await r.runs.leave('lock'), 0);
  assert.equal(r.site.posts.length, 0);
});

test('a named run without the yes, refused by our server, or for a job with an application open: nothing is kept', async () => {
  assert.deepEqual(await rig({allowed: false}).runs.one(url(1), false, [job(1)]), {ok: false, code: 'consent'});
  const r = rig();
  r.site.refuse = {ok: false, status: 403, code: 'fill-first', error: 'Fill one first.'};
  assert.deepEqual(await r.runs.one(url(1), true, r.jobs.apply), {ok: false, code: 'fill-first', error: 'Fill one first.'});
  assert.deepEqual([r.runs.elsewhere('one', T0), r.settings.cloudRunRefused], [false, undefined]);
  assert.equal(await r.state(1), 'needs_user_handoff', 'it can be applied to again');
  assert.deepEqual(await r.runs.one(url(2), false, r.jobs.apply), {ok: false, code: 'fill-first', error: 'Fill one first.'});
  assert.equal(await r.state(2), 'needs_user_handoff', 'a refused fill-only run is this computer\'s again too');
  r.records.clear();
  r.site.refuse = null;
  await r.store.queue(url(3), 'mine', 'fill', {...AUTO, mode: 'fill'});
  r.records.set('mine', {id: 'mine', url: url(3)});
  assert.equal((await r.runs.one(url(3), false, [job(3)])).ok, false, 'an open application is never filled a second time beside itself');
  assert.equal(r.site.posts.length, 2);
});

// A272 (seen 23 Dec 2026): Cancel on a form whose server run had ended, then a new server fill of the same job: "stopped" within a second. The first Stop was answered 404, so it was told again, by the job's code, into the new run.
const liveIn = (r, task) => [...r.site.runs.values()].filter(row => row.task === task && row.state === 'queued').flatMap(row => row.jobs.map(each => each.job));
async function filledThenCancelled(r, {offline = false} = {}) {
  await r.runs.one(url(1), false, r.jobs.apply);
  Object.assign(r.site.start('fill', ['prepared']), {state: 'finished'});
  r.now += HOUR;
  await r.runs.back({all: true});
  const session = [...r.records.keys()][0];
  if (offline) r.site.net = 'lost';
  await r.runs.stopFor(session);
  await r.store.handoff(url(1), session, '', 'cancelled');
  r.records.delete(session);
}

test('A272: a Stop for a run that is over is answered once, never told again, and the job\'s next run stays alive', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  r.site.strict = true;
  await filledThenCancelled(r);
  assert.deepEqual(await r.runs.one(url(1), false, r.jobs.apply), {ok: true});
  await r.runs.back();
  assert.deepEqual([r.site.stopped, liveIn(r, 'fill')], [['J1'], ['J1']]);
});

test('A272: a Stop pressed with no network is told before the job goes out again, never after; while it cannot be told, the job does not go', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  r.site.strict = true;
  await filledThenCancelled(r, {offline: true});
  assert.deepEqual(await r.runs.one(url(1), false, r.jobs.apply), {ok: false, code: 'no-answer'});
  assert.equal(r.site.posts.length, 1);
  r.site.net = 'ok';
  assert.deepEqual(await r.runs.one(url(1), false, r.jobs.apply), {ok: true});
  await r.runs.back();
  assert.deepEqual([r.site.stopped, liveIn(r, 'fill')], [['J1'], ['J1']]);
});

test('A272: "no such run" while the hand-over is unanswered is not the end: it may still arrive, so the Stop is told again', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  r.site.strict = true;
  r.site.net = 'late';
  await r.runs.one(url(1), false, r.jobs.apply);
  const session = [...r.records.keys()][0];
  r.site.net = 'ok';
  r.site.runs.clear();   // not arrived yet: the site knows nothing of it
  await r.runs.stopFor(session);
  assert.equal(r.settings.cloudRuns.entries[0].jobs[0].heard, undefined);
});

test('A272: a Stop by address reaches the newest run of the job, not an earlier one still in the book', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  r.site.strict = true;
  await filledThenCancelled(r);
  await r.runs.one(url(1), false, r.jobs.apply);
  assert.equal(await r.runs.stopForUrl(url(1)), true);
  assert.deepEqual([r.site.stopped, liveIn(r, 'fill')], [['J1', 'J1'], []]);
});
