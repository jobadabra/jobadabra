// Guard: safety — Ready to send and Apply for me start applications with nobody pressing (lib/scheduled-apply.js; owner, 13 Dec 2026): without this a schedule could submit with Full automation off, take a
// LinkedIn or weak job or a form nobody checked, run more than twice a day, send a job without its own tailored CV and letter, spend AI without a limit, or make Ready to send press Submit.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APPLY_HOURS, CHOICES, DEFAULTS, crons} from '../../../lib/cadence.js';
import {MAX_CHECKS, MAX_TAILORS, MIN_FIT, PER_RUN, cloudMarks, createScheduledApply, prepared, dueSlot, mayTake, nextApplyAt, roomFor} from '../../../lib/scheduled-apply.js';
import {STRONG_FIT} from '../../../renderer/jobs-view.js';

const at = (hour, minute = 0, day = 14) => new Date(2026, 11, day, hour, minute).getTime();
const iso = ms => new Date(ms).toISOString();
const AUTO = {mode: 'auto', chosenAt: iso(at(8, 0, 1)), autoConfirmedAt: iso(at(8, 0, 1))};
const job = (n, extra = {}) => ({url: `https://jobs.example.com/${n}`, code: `J${n}`, title: `Role ${n}`, company: 'Example', status: 'unreviewed', stage: 'Kit ready', kit: true, tailored: true, letter: true, fit: 80, ...extra});

const READY = {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, questions: ['Notice period'], match: {missing: [], unjudged: 0, unnamed: 0}};   // words-ok: our own read's fields
const MISSING = {...READY, match: {missing: [{label: 'Salary'}], unjudged: 0, unnamed: 0}}, CAPTCHA = {...READY, captcha: true, simple: false};   // words-ok: our own read's fields

// A store, a clock and a batch that records what it was asked; `jobs` is the whole list, the batch "starts" the first n the reader lets through.
function setup(settings, {jobs = [1, 2, 3, 4, 5].map(n => job(n)), sessions = [], answer = null, reads = {}, stored = {}, noKit = [], unstarted = [], gate = {ok: true}, refuse = false, canRead = true, browser = {missing: false}, told = true, cloud = null, tailor = null, pro = {is: false}, asked = () => false, net = {up: true}} = {}) {
  const state = {now: at(8, 30), settings: {setupDone: true, ...settings, ...(told ? {readyToldAt: iso(at(7)), schedule: {ready: 0, ...settings.schedule}} : {})}, batches: [], checked: [], made: []};
  const storage = {settings: () => state.settings, saveSettings: patch => (state.settings = {...state.settings, ...patch})};
  const applyBatch = async (options, {list}) => {
    const read = await list(storage);
    state.batches.push({...options, offered: read.jobs.map(each => each.url)});
    if (answer) return answer();
    return {ok: true, outcomes: read.jobs.slice(0, options.n).map(each => ({url: each.url, status: unstarted.includes(each.code) ? 'failed' : 'started'}))};
  };
  const readOf = url => (url in reads ? reads[url] : READY);
  const step = {askedNow: () => asked(state), storedCheck: async each => stored[each.url] || null,
    checkOne: async each => { if (refuse) return {kit: {ok: false, refused: true}, check: null, stored: false};
      const kit = noKit.includes(each.code) ? {ok: false, error: 'the posting could not be read'} : {ok: true};
      if (stored[each.url]) return {kit, check: stored[each.url], stored: true};
      state.checked.push(each.code); return {kit, check: readOf(each.url), stored: false}; }};
  const {check, ahead} = createScheduledApply(storage, {applyBatch, tailor: async each => { state.made.push(each.code); const answer = tailor ? await tailor(each) : {ok: true, letter: true}; if (answer.ok) Object.assign(each, {tailored: true, letter: answer.letter}); return answer; }, pro: () => pro.is, readiness: () => step, canQueue: () => gate, canRead: () => canRead, browserMissing: () => browser.missing, online: async () => { await net.during?.(); return net.up; }, tellWaits: (kind, tally) => (state.told ||= []).push(tally ? `${kind} ${JSON.stringify(tally)}` : kind), askBrowser: () => { state.asked = (state.asked || 0) + 1; }, ...(cloud ? {cloud: () => cloud} : {}), list: async () => ({jobs}), sessions: {list: () => sessions, byUrl: url => sessions.find(each => each.url === url) || null}, clock: () => state.now, log: () => {}});
  return {state, check, ahead, go: async ms => { state.now = ms; await check(); }};
}

test('Ready to send is on by default, and nothing runs before the person was told about it', async () => {
  const {state, check, go} = setup({apply: AUTO}, {told: false});   // an install that never chose anything
  await check();
  for (const hour of [9, 12, 17]) await go(at(hour, 5));
  assert.deepEqual([state.batches.length, state.checked, state.settings.scheduledApply], [0, [], undefined], 'no check, no form, no mark');
  state.settings = {...state.settings, readyToldAt: iso(at(17, 10))};   // the notice was shown at 17:10
  await go(at(17, 15)); await go(at(18, 0));
  assert.equal(state.batches.length, 0, 'the time that passed before they knew is not made up');
  await go(at(9, 5, 15));
  assert.deepEqual(state.batches.map(batch => batch.pick), ['fill'], 'the next morning it fills, and never submits');
});

test('Apply for me starts off, and neither schedule ever becomes a GitHub schedule', async () => {
  assert.deepEqual([DEFAULTS.ready, DEFAULTS.apply], [2, 0]);
  assert.deepEqual(CHOICES.apply, [0, 1, 2]);
  assert.deepEqual(APPLY_HOURS, {1: [9], 2: [9, 17]});
  assert.deepEqual(crons({schedule: {ready: 2, apply: 2}}, 0), crons({}, 0));
  const {state, go} = setup({apply: AUTO});
  for (const hour of [8, 9, 12, 17, 23]) await go(at(hour, 5));
  assert.equal(state.batches.length, 0);
});

test('Ready to send always asks for the mode that never submits, even with Full automation confirmed', async () => {
  const {state, check, go} = setup({schedule: {ready: 1}, apply: AUTO});
  await check();   // 08:30: the row was just turned on
  await go(at(9, 3));
  assert.deepEqual(state.batches.map(({mode, pick, n}) => ({mode, pick, n})), [{mode: 'settings', pick: 'fill', n: 3}]);
});

test('a run with the AI in use known paused is skipped before any check, kit or batch asks it; the hour over, it runs', async () => {
  const paused = {aiEngine: 'gemini', aiPaused: {engine: 'gemini', reason: 'limit', at: iso(at(8, 45))}};
  const {state, check, go} = setup({schedule: {ready: 1}, ...paused});
  await check();
  await go(at(9, 3));
  assert.deepEqual([state.batches.length, state.checked.length, state.made.length], [0, 0, 0]);
  const later = setup({schedule: {ready: 1}, ...paused, aiPaused: {...paused.aiPaused, at: iso(at(7, 30))}});
  await later.check();
  await later.go(at(9, 3));
  assert.equal(later.state.batches.length, 1);
});

test('Apply for me starts nothing unless Settings holds a confirmed Full automation at that moment', async () => {
  for (const apply of [undefined, {mode: 'check'}, {mode: 'fill', chosenAt: iso(1)}, {mode: 'auto', chosenAt: iso(1)}, {...AUTO, mode: 'fill'}]) {
    const {state, check, go} = setup({schedule: {apply: 2}, apply});
    await check(); await go(at(9, 3)); await go(at(17, 3));
    assert.equal(state.batches.length, 0, JSON.stringify(apply));
  }
  const {state, check, go} = setup({schedule: {apply: 2}, apply: AUTO});
  await check(); await go(at(9, 3));
  assert.equal(state.batches[0].pick, 'auto');
  state.settings.apply = {...AUTO, mode: 'check'};   // switched off between the two runs
  await go(at(17, 3));
  assert.equal(state.batches.length, 1);
});

test('a run takes Strong matches only, never LinkedIn, an unreadable address, an open application or a job it already took', () => {
  assert.equal(MIN_FIT, STRONG_FIT);
  const jobs = [job(1), job(2, {fit: 69}), job(3, {fit: null}), job(4, {url: 'https://www.linkedin.com/jobs/view/4'}), job(5, {url: 'not an address'}), job(6), job(7), job(8, {fit: 70})];
  const kept = mayTake(jobs, {taken: [jobs[5].url], open: url => url === jobs[6].url});
  assert.deepEqual(kept.map(each => each.code), ['J1', 'J8']);
});

test('at most 3 a run and 2 runs a day, and the second run never offers the first run\'s jobs', async () => {
  const {state, check, go} = setup({schedule: {apply: 2}, apply: AUTO}, {jobs: [1, 2, 3, 4, 5, 6, 7].map(n => job(n))});
  await check();
  for (let hour = 9; hour < 24; hour++) for (const minute of [3, 13, 43]) await go(at(hour, minute));
  assert.deepEqual(state.batches.map(batch => batch.n), [PER_RUN, PER_RUN]);
  assert.deepEqual(state.batches[1].offered, [4, 5, 6].map(n => job(n).url));
});

test('an app opened late catches up once; yesterday\'s missed time is not run today', async () => {
  const settings = {setupDone: true, schedule: {ready: 2}, readyToldAt: iso(at(7)), scheduledApply: {ready: {since: iso(at(17, 5, 12))}}};
  assert.equal(dueSlot(settings, 'ready', at(8, 0)), null);
  assert.equal(nextApplyAt(settings, 'ready', at(8, 0)), at(9));
  const {state, go} = setup(settings);
  await go(at(19)); await go(at(19, 10));
  assert.equal(state.batches.length, 1);
  assert.equal(nextApplyAt(state.settings, 'ready', at(19, 10)), at(9, 0, 15));
});

test('a row turned on (or off and on again) waits for its next time instead of starting at once', async () => {
  const {state, go} = setup({schedule: {ready: 1}});
  await go(at(14));
  await go(at(14, 10));
  state.settings.schedule = {ready: 0}; await go(at(14, 20));
  state.settings.schedule = {ready: 1}; await go(at(10, 0, 16));
  assert.equal(state.batches.length, 0);
  await go(at(9, 1, 17));
  assert.equal(state.batches.length, 1);
});

test('a run that fails is not tried again for the same time', async () => {
  const {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, {answer: () => { throw new Error('no browser'); }});
  await check(); await go(at(9, 3)); await go(at(9, 13));
  assert.equal(state.batches.length, 1);
});

test('Ready to send tops up to 3 forms waiting; handed-over, finished and Full automation ones do not count', () => {
  const form = (state, extra = {}) => ({background: {mode: 'fill', state}, ...extra});
  assert.equal(roomFor('ready', [form('ready_for_review'), form('filling')]), 1);
  assert.equal(roomFor('ready', [form('ready_for_review'), form('queued'), form('preflight')]), 0);
  assert.equal(roomFor('ready', [form('needs_user_handoff', {background: {mode: 'fill', state: 'needs_user_handoff', reason: 'filled_on_server'}})]), 2, 'a form our server filled waits too');
  assert.equal(roomFor('ready', [form('needs_user_handoff'), form('ready_for_review', {outcome: 'submitted'}), {background: {mode: 'auto', state: 'filling'}}, {}]), 3);
});

test('Apply for me takes only forms the check found fully ready; a captcha, a missing answer, an unmatched or unread form is never sent', async () => {
  const jobs = [1, 2, 3, 4, 5, 6].map(n => job(n, {fit: 90 - n}));
  const reads = {[jobs[0].url]: CAPTCHA, [jobs[1].url]: MISSING, [jobs[2].url]: {...READY, match: undefined}, [jobs[3].url]: null, [jobs[4].url]: {unreadable: true}};
  const {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, reads});
  await check(); await go(at(9, 3));
  assert.deepEqual(state.batches.map(batch => [batch.offered, batch.n]), [[[jobs[5].url], 1]]);
  const none = setup({schedule: {apply: 1}, apply: AUTO}, {jobs: jobs.slice(0, 5), reads});
  await none.check(); await none.go(at(9, 3));
  assert.equal(none.state.batches.length, 0, 'no ready job: nothing starts');
});

test('a form the check matches now counts as ready', async () => {
  const jobs = [job(1)], state = {settings: {setupDone: true, schedule: {apply: 1}, apply: AUTO, scheduledApply: {apply: {since: iso(at(8))}}}}, batches = [];
  const storage = {settings: () => state.settings, saveSettings: patch => (state.settings = {...state.settings, ...patch})};
  const {check} = createScheduledApply(storage, {browserMissing: () => false, applyBatch: async options => { batches.push(options); return {ok: true}; }, canQueue: () => ({ok: true}), canRead: () => true, list: async () => ({jobs}), sessions: {list: () => [], byUrl: () => null}, clock: () => at(9, 3), log: () => {},
    readiness: () => ({checkOne: async () => ({kit: {ok: true}, check: READY, stored: false})})});
  await check();
  assert.equal(batches.length, 1);
});

test('with both on, Apply for me sends the ready forms and Ready to send fills the ones that need the person', async () => {
  const jobs = [1, 2, 3, 4, 5].map(n => job(n, {fit: 90 - n})), stored = {[jobs[1].url]: MISSING};
  const {state, check, go} = setup({schedule: {ready: 1, apply: 1}, apply: AUTO}, {jobs, stored});
  await check(); await go(at(9, 3));
  assert.deepEqual(state.batches.map(batch => [batch.pick, batch.offered]), [['auto', [jobs[0].url, jobs[2].url, jobs[3].url]], ['fill', [jobs[1].url]]]);
});

test('a run makes at most 8 new checks, and a page that could not be read is not opened at every run', async () => {
  const jobs = Array.from({length: 12}, (_, n) => job(n + 1, {fit: 95 - n})), reads = Object.fromEntries(jobs.map(each => [each.url, {unreadable: true}]));
  const {state, check, go} = setup({schedule: {apply: 2}, apply: AUTO}, {jobs, reads});
  await check(); await go(at(9, 3));
  assert.equal(state.checked.length, MAX_CHECKS);
  await go(at(17, 3));
  assert.deepEqual(state.checked.slice(MAX_CHECKS), ['J9', 'J10', 'J11', 'J12']);
});

test('a check that failed is tried again at a later run, after the jobs not tried yet, and is taken once it works', async () => {
  const jobs = Array.from({length: 10}, (_, n) => job(n + 1, {fit: 95 - n})), reads = Object.fromEntries(jobs.map(each => [each.url, null]));
  const {state, check, go} = setup({schedule: {apply: 2}, apply: AUTO}, {jobs, reads});
  await check(); await go(at(9, 3));
  assert.deepEqual([state.batches.length, state.settings.scheduledApply.unread], [0, undefined]);
  for (const url of Object.keys(reads)) delete reads[url];
  await go(at(17, 3));
  assert.deepEqual(state.checked.slice(MAX_CHECKS), ['J9', 'J10', 'J1'], 'the two not tried come first, then the best that failed');
  assert.equal(state.batches[0].n, 3);
});

// Why (13 Dec 2026, live check): on a busy computer 3 of 10 forms never opened. That says nothing about the job, so it must not lose its place for good; a posting that is gone must.
test('a page that never opened is tried again at a later run; a posting that is gone is not', async () => {
  const jobs = [job(1, {fit: 95}), job(2, {fit: 94})], reads = {[jobs[0].url]: {unreadable: true, why: 'unreadable', opened: false}, [jobs[1].url]: {unreadable: true, why: 'posting_gone'}};
  const {state, check, go} = setup({schedule: {apply: 2}, apply: AUTO}, {jobs, reads});
  await check(); await go(at(9, 3));
  assert.deepEqual(state.checked, ['J1', 'J2']);
  await go(at(17, 3));
  assert.deepEqual(state.checked.slice(2), ['J1']);
});

test('a job whose application could not be written, or that did not start, never holds up the others (practice app, 13 Dec 2026)', async () => {
  const jobs = Array.from({length: 9}, (_, i) => job(i + 1, {fit: 95 - i}));
  const {state, check, go} = setup({schedule: {apply: 2}, apply: AUTO}, {jobs, noKit: ['J1', 'J2', 'J3'], stored: {[jobs[0].url]: READY}, unstarted: ['J4']});
  await check(); await go(at(9, 3));
  assert.deepEqual(state.batches[0].offered, [jobs[3].url, jobs[4].url, jobs[5].url], 'the first three have no application to send: the run takes the next ones');
  await go(at(17, 3));
  assert.deepEqual(state.batches[1].offered, [jobs[6].url, jobs[7].url, jobs[8].url], 'the one that did not start waits behind the jobs not tried yet');
});

test('while the hidden browser fills or sends a form only stored checks are used, and no form is marked unread for it', async () => {
  const jobs = [job(1, {fit: 90}), job(2)];
  const {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, canRead: false, stored: {[jobs[1].url]: READY}});
  await check(); await go(at(9, 3));
  assert.deepEqual([state.checked, state.batches[0].offered, state.settings.scheduledApply.unread], [[], [jobs[1].url], undefined]);
});

test('a batch that cannot start, or an AI that cannot run, checks no further job and starts nothing', async () => {
  for (const given of [{gate: {ok: false, error: 'no browser'}}, {refuse: true}]) {
    const {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, given);
    await check(); await go(at(9, 3));
    assert.deepEqual([state.checked, state.batches], [[], []]);
    assert.equal(state.settings.scheduledApply.unread, undefined);
  }
});

test('a run our servers have, or have not answered about, never starts here: the site is asked first, and a run given back runs at once', async () => {
  const order = [], cloud = {out: true, back: async () => { order.push('asked'); }, elsewhere: () => { order.push('looked'); return cloud.out; }};
  const {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, {cloud});
  await check(); order.length = 0;
  await go(at(9, 3));
  assert.deepEqual([order, state.batches.length], [['asked', 'looked'], 0]);
  cloud.out = false;
  await go(at(9, 13));
  assert.equal(state.batches.length, 1, 'its time was not used up by the wait');
});

test('a run still written as handed over is left alone even before the app can ask about it', async () => {
  const {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO, cloudRuns: {entries: [{kind: 'apply', task: 'auto', run: 'x', state: 'sent', jobs: []}]}});
  await check(); await go(at(9, 3));
  assert.equal(state.batches.length, 0);
});

test('the jobs a departure hands over: only those with a stored check in the run\'s groups, never more than there is room for, nothing drafted', async () => {
  const jobs = [1, 2, 3, 4, 5, 6].map(n => job(n, {fit: 90 - n})), stored = {[jobs[0].url]: MISSING, [jobs[1].url]: READY, [jobs[2].url]: CAPTCHA, [jobs[3].url]: READY, [jobs[4].url]: READY, [jobs[5].url]: READY};
  const storage = {settings: () => ({schedule: {apply: 1, ready: 1}, apply: AUTO})}, sessions = {list: () => [], byUrl: () => null};
  const readiness = {storedCheck: async each => stored[each.url] || null, checkOne: () => assert.fail('nothing is drafted or read on the way out')};
  const picked = await prepared(storage, 'apply', jobs, {sessions, readiness, except: new Set([jobs[3].url])});
  assert.deepEqual(picked.map(each => each.code), ['J2', 'J5', 'J6']);
  assert.deepEqual(await prepared({settings: () => ({schedule: {apply: 1}, apply: {mode: 'auto'}})}, 'apply', jobs, {sessions, readiness}), [], 'Full automation not confirmed');
});

test('a run the server did uses up its own time only, and its jobs are not picked again until they come back', () => {
  let settings = {scheduledApply: {apply: {since: iso(at(8))}, taken: []}};
  const marks = cloudMarks({settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }}, () => at(17, 30));
  marks.used('apply', at(9), ['a', 'b']);
  assert.deepEqual([settings.scheduledApply.apply.since, settings.scheduledApply.taken], [iso(at(9)), ['a', 'b']], '17:00 is still due here');
  marks.again(['a']);
  assert.deepEqual(settings.scheduledApply.taken, ['b']);
});

// Why (13 Dec 2026, the owner's app.log 09:10 UTC: "scheduled run skipped {kind: ready, why: Download Jobadabra's browser first}"): the time was used up, so the run was lost and the row said "Tomorrow 09:00" for ever.
test('a run that is due without Jobadabra\'s browser keeps its time and runs once the browser is there', async () => {
  const browser = {missing: true};
  const {state, check, go} = setup({schedule: {ready: 2}}, {browser});
  await check();
  const before = state.settings.scheduledApply;
  await go(at(8, 40));
  assert.equal(state.asked, undefined, 'not long before the run');
  await go(at(8, 55));
  assert.deepEqual([state.asked, state.told], [1, undefined], 'the window asks for the download just before the run');
  await go(at(9, 10)); await go(at(9, 20));
  const {waitSaid, ...marks} = state.settings.scheduledApply;
  assert.ok(waitSaid);
  assert.deepEqual([state.batches, state.checked, marks], [[], [], before], 'nothing is drafted, read or used up');
  assert.equal(nextApplyAt(state.settings, 'ready', at(9, 20)), at(9), 'still due');
  await go(at(17, 10));
  assert.deepEqual(state.told, ['ready'], 'Recent activity says it once a day');
  await go(at(9, 10, 15));
  assert.deepEqual(state.told, ['ready', 'ready'], 'and again the next day');
  state.now = at(9, 20);
  browser.missing = false;
  await go(at(9, 31)); await go(at(9, 41));
  assert.deepEqual(state.batches.map(batch => batch.pick), ['fill'], 'it runs, once');
  assert.equal(nextApplyAt(state.settings, 'ready', at(9, 41)), at(17));
});

test('the morning\'s run without the browser is not made up the next day, and Apply for me still needs its confirmed Full automation', async () => {
  const browser = {missing: true};
  const {state, check, go} = setup({schedule: {ready: 1, apply: 1}, apply: AUTO}, {browser});
  await check(); await go(at(9, 10));
  state.settings.apply = {...AUTO, mode: 'check'};
  browser.missing = false;
  await go(at(8, 0, 15));
  assert.equal(state.batches.length, 0);
  await go(at(9, 5, 15));
  assert.deepEqual(state.batches.map(batch => batch.pick), ['fill']);
});

test('a form that could not be tried (an application at work, the browser did not start) stays for the next run; only an unreadable page is set aside', async () => {
  const jobs = [job(1), job(2), job(3), job(4)];
  const {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, reads: {[jobs[3].url]: {unreadable: true, why: 'unreadable', opened: false}, [jobs[0].url]: {unreadable: true, why: 'busy'}, [jobs[1].url]: {unreadable: true, why: 'notStarted'}, [jobs[2].url]: {unreadable: true, why: 'unreadable'}}});
  await check(); await go(at(9, 3));
  assert.deepEqual([state.settings.scheduledApply.later, state.settings.scheduledApply.unread.map(each => each.url)], [[jobs[0].url, jobs[1].url, jobs[3].url], [jobs[2].url]]);
});

test('a job whose stored check found the posting closed is never taken', () => {
  const closed = {...job(1), posted_at: '2026-12-01', apply_readiness: JSON.stringify({v: 1, at: '2026-12-12T08:00:00Z', posted: '2026-12-01', read: {unreadable: true, why: 'posting_gone'}})};
  assert.deepEqual(mayTake([closed, job(2)]).map(each => each.url), [job(2).url]);
});

// The jobs' own CV and letter (owner, 13 Dec 2026: "Yes, prepare ahead (Recommended)", "Every job it will send (Recommended)").
const bare = (n, extra = {}) => job(n, {tailored: false, letter: false, ...extra});

test('a job without both a tailored CV and a letter is never sent: it is tailored first, and left out when that fails', async () => {
  const jobs = [bare(1, {fit: 90}), bare(2, {fit: 89}), bare(3, {fit: 88, tailored: true}), bare(4, {fit: 87})];
  const {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, tailor: async each => ({J1: {ok: false, error: 'no posting text'}, J2: {ok: true, letter: false}})[each.code] || {ok: true, letter: true}});
  await check(); await go(at(9, 3));
  assert.deepEqual([state.made, state.batches.map(batch => batch.offered)], [['J1', 'J2', 'J3', 'J4'], [[jobs[2].url, jobs[3].url]]], 'a CV without its letter is not enough');
  assert.deepEqual(state.settings.scheduledApply.later, [jobs[0].url, jobs[1].url], 'they wait for a later run, after the others');
});

test('a CV or letter that is gone when the batch reads the list keeps its job out', async () => {
  const jobs = [job(1), job(2)];
  const {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, reads: new Proxy({}, {has: () => true, get: (_, url) => { if (url === jobs[1].url) jobs[0].letter = false; return READY; }})});
  await check(); await go(at(9, 3));
  assert.deepEqual(state.batches.map(batch => batch.offered), [[jobs[1].url]]);
});

test('no CV could be tailored: nothing is sent, and Recent activity says it once a day', async () => {
  const {state, check, go} = setup({schedule: {apply: 2}, apply: AUTO}, {jobs: [bare(1)], tailor: async () => ({ok: false, refused: true})});
  await check(); await go(at(9, 3)); await go(at(17, 3));
  assert.deepEqual([state.batches, state.told], [[], ['apply {"untailored":1}']]);
});

test('only a form the check lets through is tailored, at most 4 for one time', async () => {
  const jobs = [1, 2, 3, 4, 5, 6, 7].map(n => bare(n, {fit: 90 - n})), reads = {[jobs[0].url]: CAPTCHA, [jobs[1].url]: MISSING};
  const {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, reads, tailor: async () => ({ok: false, error: 'the AI was busy'})});
  await check(); await go(at(9, 3));
  assert.deepEqual([state.made, state.made.length], [['J3', 'J4', 'J5', 'J6'], MAX_TAILORS]);
});

test('between the runs 3 jobs are prepared and nothing is started; the run then sends those, without another check or tailoring', async () => {
  const jobs = [1, 2, 3, 4, 5].map(n => bare(n, {fit: 90 - n})), stored = {};
  const given = setup({schedule: {apply: 2}, apply: AUTO}, {jobs, stored}), {state, check, ahead, go} = given;
  await check(); await ahead(); await ahead();
  assert.deepEqual([state.checked, state.made, state.batches], [['J1', 'J2', 'J3'], ['J1', 'J2', 'J3'], []]);
  for (const each of jobs.slice(0, 3)) stored[each.url] = READY;
  jobs.push(bare(6, {fit: 99}));   // a better one found after: it waits for the next run, so this one starts at once
  await go(at(9, 3));
  assert.deepEqual([state.checked.length, state.made.length, state.batches[0].offered], [3, 3, jobs.slice(0, 3).map(each => each.url)]);
});

test('what was made ahead counts for its run, and the list is looked at again only an hour later', async () => {
  const jobs = [1, 2, 3, 4, 5].map(n => bare(n, {fit: 90 - n}));
  const {state, check, ahead, go} = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, tailor: async () => ({ok: false, error: 'the AI was busy'})});
  state.now = at(6); await check(); await ahead();
  assert.equal(state.made.length, MAX_TAILORS);
  state.now = at(7, 30); await ahead(); await go(at(9, 3));
  assert.equal(state.made.length, MAX_TAILORS, 'the money limit is per time of the day, not per try');
  const few = setup({schedule: {apply: 1}, apply: AUTO}, {jobs: [bare(1)]});
  few.state.now = at(6); await few.check(); await few.ahead();
  few.state.settings.extra = true; few.state.now = at(6, 30); await few.ahead();
  assert.equal(few.state.settings.scheduledApply.ahead.at, at(6));
});

test('nothing is prepared while both are off, Full automation is not confirmed, the browser is missing or at work, a run is due, or our servers have the run', async () => {
  const jobs = [bare(1)], on = {schedule: {apply: 1}, apply: AUTO};
  for (const [settings, given, now] of [[{apply: AUTO}, {}], [{...on, apply: {mode: 'auto'}}, {}], [on, {browser: {missing: true}}], [on, {canRead: false}], [on, {}, at(9, 3)], [on, {gate: {ok: false, error: 'no'}}], [on, {cloud: {back: async () => {}, elsewhere: () => true}}]]) {
    const {state, check, ahead} = setup(settings, {jobs, ...given});
    await check(); state.now = now || state.now; await ahead();
    assert.deepEqual([state.checked, state.made, state.batches], [[], [], []], JSON.stringify(settings));
  }
});

test('a run that becomes due stops the preparing after the job it is at', async () => {
  const jobs = [1, 2, 3].map(n => bare(n, {fit: 90 - n}));
  const given = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, tailor: async () => { given.state.now = at(9, 1); return {ok: true, letter: true}; }});
  await given.check(); await given.ahead();
  assert.deepEqual(given.state.made, ['J1']);
});

test('our servers get only jobs already tailored on this computer', async () => {
  const jobs = [bare(1), job(2), bare(3, {tailored: true})], stored = Object.fromEntries(jobs.map(each => [each.url, READY]));
  const storage = {settings: () => ({schedule: {apply: 1}, apply: AUTO})};
  const picked = await prepared(storage, 'apply', jobs, {sessions: {list: () => [], byUrl: () => null}, readiness: {storedCheck: async each => stored[each.url]}});
  assert.deepEqual(picked.map(each => each.code), ['J2']);
});

test('preparing gives way to a check the person asks for: it does not start beside one, stops before the next step, and goes on at the next look', async () => {
  const jobs = [1, 2, 3].map(n => bare(n, {fit: 90 - n}));
  const given = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, asked: state => !!state.person}), {state, check, ahead} = given;
  state.now = at(6); await check();
  state.person = true; await ahead();
  assert.deepEqual([state.checked, state.made], [[], []]);
  state.person = false;
  const push = state.checked.push.bind(state.checked); state.checked.push = code => { state.person = true; return push(code); };   // the press comes while the first form is read
  await ahead();
  assert.deepEqual([[...state.checked], state.made], [['J1'], []], 'no CV is tailored beside it');
  state.checked.push = push; state.person = false; state.now = at(6, 10); await ahead();
  assert.deepEqual(state.made, ['J1', 'J2', 'J3'], 'ten minutes later, not an hour');
});

test('the hand-over hears of each job that only lacks its CV or letter, as far as the run had room, and never of one whose form is not for it', async () => {
  const pick = async (jobs, later = []) => {
    const stored = Object.fromEntries(jobs.map(each => [each.url, each.code === 'J9' ? CAPTCHA : READY])), waits = [];
    const picked = await prepared({settings: () => ({schedule: {apply: 1}, apply: AUTO, scheduledApply: {later: later.map(each => each.url)}})}, 'apply', jobs, {onWait: each => waits.push(each.code), sessions: {list: () => [], byUrl: () => null}, readiness: {storedCheck: async each => stored[each.url]}});
    return [picked.map(each => each.code), waits];
  };
  assert.deepEqual(await pick([bare(1, {fit: 99}), job(2), bare(9), bare(3, {tailored: true}), bare(4)]), [['J2'], ['J1', 'J3']]);
  assert.deepEqual(await pick([bare(1, {fit: 99}), job(2), job(3), job(4)]), [['J2', 'J3', 'J4'], []], 'a full run left nobody out');
  const tried = [job(3), job(4)];   // finished, but put after the others: their last start failed
  assert.deepEqual(await pick([job(1), bare(2), bare(5), ...tried], tried), [['J1', 'J3', 'J4'], []], 'a job that waits takes no place from one that can go');
});

// The owner's app.log (via coordinator 27): 18 Dec 01:17 UTC "ready 3, checks 8, tailors 3" was prepared, and the 09:02 run said "no job is ready". The same on 20 Dec.
test('a run whose checks were all made ahead still sends the 3 jobs prepared for it, and makes no new check', async () => {
  const jobs = Array.from({length: 12}, (_, n) => bare(n + 1, {fit: 95 - n})), stored = {}, reads = Object.fromEntries(jobs.slice(0, 5).map(each => [each.url, CAPTCHA]));
  const {state, check, ahead, go} = setup({schedule: {apply: 2}, apply: AUTO}, {jobs, stored, reads});
  state.now = at(1, 10); await check(); await ahead();
  const {checks, tailors} = state.settings.scheduledApply.ahead;
  assert.deepEqual([checks, tailors, state.made], [MAX_CHECKS, 3, ['J6', 'J7', 'J8']], '5 forms were not for this run, the next 3 are ready: every check is used');
  for (const each of jobs.slice(0, 8)) { stored[each.url] = reads[each.url] || READY; each.apply_readiness = '{}'; }
  await go(at(9, 2));
  assert.deepEqual(state.batches.map(batch => batch.offered), [['J6', 'J7', 'J8'].map(code => jobs.find(each => each.code === code).url)]);
  assert.deepEqual([state.checked.length, state.made.length], [MAX_CHECKS, 3], 'the limit still stops every new check and tailoring');
});

test('with every check used, a job nobody checked is never sent, and the jobs that failed before keep their place at the end', async () => {
  const jobs = [1, 2, 3].map(n => job(n)), {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, {jobs});
  state.now = at(8); await check();
  state.settings = {...state.settings, scheduledApply: {...state.settings.scheduledApply, later: [jobs[0].url], ahead: {kind: 'apply', slot: at(9), at: at(8), checks: MAX_CHECKS, tailors: 0, full: false}}};
  await go(at(9, 2));
  assert.deepEqual([state.batches, state.checked, state.settings.scheduledApply.later], [[], [], [jobs[0].url]]);
});

test('with every tailoring used, a later job that already has its CV and letter still goes, and no check is spent on one that cannot', async () => {
  const jobs = [bare(1, {fit: 95}), bare(2, {fit: 94}), job(3, {fit: 90})], {state, check, go} = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, stored: {[job(3).url]: READY}});
  state.now = at(8); await check();
  state.settings = {...state.settings, scheduledApply: {...state.settings.scheduledApply, later: [jobs[2].url], ahead: {kind: 'apply', slot: at(9), at: at(8), checks: 4, tailors: MAX_TAILORS, full: false}}};
  await go(at(9, 2));
  assert.deepEqual([state.batches.map(batch => batch.offered), state.checked, state.made], [[[jobs[2].url]], [], []]);
});

// The owner's app.log, 19 Dec 2026 09:08 UTC: every check failed on the name lookup (7 of 8), the run said "no job is ready" and its time was used up.
test('with no network a run waits and nothing is prepared; it runs once the network is back', async () => {
  const net = {up: false}, {state, check, ahead, go} = setup({schedule: {apply: 1}, apply: AUTO}, {net});
  await check(); await ahead();
  assert.deepEqual([state.checked, state.settings.scheduledApply.ahead], [[], undefined], 'no check is spent on a dead network');
  await go(at(9, 2)); await go(at(9, 12));
  assert.deepEqual([state.batches, state.checked, nextApplyAt(state.settings, 'apply', at(9, 12))], [[], [], at(9)], 'still due');
  net.up = true;
  await go(at(9, 22)); await go(at(9, 32));
  assert.deepEqual(state.batches.map(batch => batch.n), [3], 'it runs, once');
});

// Both reviews of #4976, 20 Dec 2026: a check the network ended counted as one of the 8, so the run that came back could check nobody and used up its time.
test('a check that lost the network is not used up: the run ends there, stays due, and checks and sends the jobs once the network is back', async () => {
  const jobs = Array.from({length: 8}, (_, n) => job(n + 1)), reads = Object.fromEntries(jobs.map(each => [each.url, {unreadable: true, why: 'offline'}]));
  reads[jobs[0].url] = READY;
  const stored = {}, {state, check, go, ahead} = setup({schedule: {apply: 2}, apply: AUTO}, {jobs, reads, stored});
  await check(); await ahead();
  stored[jobs[0].url] = READY;   // its check was kept (lib/apply-readiness.js save)
  assert.deepEqual([state.settings.scheduledApply.ahead.checks, state.settings.scheduledApply.ahead.at], [1, 0], 'preparing ahead goes on at the next look');
  await go(at(9, 2));
  assert.deepEqual([state.batches, nextApplyAt(state.settings, 'apply', at(9, 3)), state.settings.scheduledApply.ahead.checks], [[], at(9), 1], 'still due, one check used');
  assert.deepEqual([state.settings.scheduledApply.unread || [], state.settings.scheduledApply.later || []], [[], []], 'every job keeps its place');
  for (const each of jobs) reads[each.url] = READY;
  await go(at(9, 12));
  assert.deepEqual(state.batches.map(batch => batch.offered.length), [3]);
});

test('a run that starts while preparing ahead asks about the network is never joined by a second preparation', async () => {
  const net = {up: true}, {state, check, go, ahead} = setup({schedule: {apply: 1}, apply: AUTO}, {net});
  await check();
  let run = null;
  net.during = async () => { net.during = null; run = go(at(9, 2)); };
  await Promise.all([ahead(), (async () => { while (!run) await new Promise(setImmediate); await run; })()]);
  assert.equal(state.batches.length, 1);
  assert.equal(state.settings.scheduledApply.ahead, undefined, 'the preparation stepped back: it wrote nothing and did not free the run\'s turn');
});

test('a network lost during a run gives the run its time back, unless something started', async () => {
  const net = {up: true}, jobs = [1, 2, 3].map(n => job(n)), reads = Object.fromEntries(jobs.map(each => [each.url, null]));
  const lost = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, reads, net, asked: () => false, stored: new Proxy({}, {get: () => { net.up = false; return undefined; }})});
  await lost.check(); await lost.go(at(9, 2));
  assert.deepEqual([lost.state.batches, nextApplyAt(lost.state.settings, 'apply', at(9, 3))], [[], at(9)], 'the run is still due');
  assert.equal(lost.state.settings.scheduledApply.ahead.checks, 0, 'checks the network ended are made again');
  for (const each of jobs) reads[each.url] = CAPTCHA;
  await lost.go(at(9, 12));
  assert.equal(nextApplyAt(lost.state.settings, 'apply', at(9, 13)), at(9), 'the network is down: it waits');
  const spent = {up: true}, costly = Array.from({length: 12}, (_, n) => job(n + 1)), twice = setup({schedule: {apply: 1}, apply: AUTO}, {jobs: costly, reads: Object.fromEntries(costly.map(each => [each.url, CAPTCHA])), net: spent, stored: new Proxy({}, {get: () => { spent.up = false; return undefined; }})});
  await twice.check(); await twice.go(at(9, 2)); spent.up = true; await twice.go(at(9, 12));
  assert.equal(twice.state.checked.length, MAX_CHECKS, 'the same time never gets its 8 checks twice');
  const sent = setup({schedule: {apply: 1}, apply: AUTO}, {jobs, net: {up: true}});
  await sent.check(); await sent.go(at(9, 2));
  assert.deepEqual([sent.state.batches.length, nextApplyAt(sent.state.settings, 'apply', at(9, 3))], [1, at(9, 0, 15)], 'one that started something never runs twice for one time');
});

const ALL = {applyAll: {at: iso(at(8)), answer: 'yes'}}, DAY = {schedule: {apply: 1}, apply: AUTO, scheduledApply: {apply: {since: iso(at(8))}}};
const many = n => Array.from({length: n}, (_, i) => job(i + 1));

test('on Pro, with their yes, every ready job goes: 3 at a time, one after the other, and the end is quiet', async () => {
  const sessions = [], {state, go} = setup({...DAY, ...ALL}, {jobs: many(8), pro: {is: true}, sessions});
  await go(at(9, 5));
  assert.equal(state.batches.length, 1);
  sessions.push({id: 's', background: {mode: 'auto', state: 'filling'}});
  await go(at(9, 15));
  assert.equal(state.batches.length, 1, 'the next ones wait until the last are through');
  sessions.length = 0;
  for (const minute of [25, 35, 45, 55]) await go(at(9, minute));
  assert.deepEqual(state.batches.map(batch => batch.n), [3, 3, 2]);
  assert.ok(state.batches.every(batch => batch.pick === 'auto'));
  assert.equal(new Set(state.settings.scheduledApply.taken).size, 8, 'each job once');
  assert.equal(state.settings.scheduledApply.more, null);
});

test('the limit stays: not on Pro, no yes, a no, Pro that ended, Ready to send, or yesterday\'s rest', async () => {
  const runs = async (settings, pro, hours = [at(9, 5), at(9, 15), at(9, 25)]) => { const w = setup({...DAY, ...settings}, {jobs: many(8), pro}); for (const hour of hours) await w.go(hour); return w.state.batches.length; };
  assert.equal(await runs(ALL, {is: false}), 1);
  assert.equal(await runs({}, {is: true}), 1);
  assert.equal(await runs({applyAll: {at: iso(at(8)), answer: 'no'}}, {is: true}), 1);
  assert.equal(await runs({...ALL, schedule: {ready: 1}, scheduledApply: {ready: {since: iso(at(8))}}}, {is: true}), 1);
  assert.equal(await runs(ALL, {is: true}, [at(23, 50), at(0, 10, 15)]), 1, 'a new day starts at its own time');
  const ended = {is: true}, w = setup({...DAY, ...ALL}, {jobs: many(8), pro: ended});
  await w.go(at(9, 5)); ended.is = false; await w.go(at(9, 15));
  assert.equal(w.state.batches.length, 1);
});

test('without a daily limit every other rule holds in each run, and one that starts nothing ends it', async () => {
  const jobs = [...many(3), job(4, {fit: 69}), {...job(5), url: 'https://www.linkedin.com/jobs/view/5'}, job(6), job(7)], reads = {[jobs[5].url]: CAPTCHA, [jobs[6].url]: MISSING};
  const w = setup({...DAY, ...ALL}, {jobs, reads, pro: {is: true}});
  for (const minute of [5, 15, 25, 35]) await w.go(at(9, minute));
  assert.deepEqual([w.state.batches.length, w.state.settings.scheduledApply.taken], [1, jobs.slice(0, 3).map(each => each.url)]);
  const off = setup({...DAY, ...ALL}, {jobs: many(8), pro: {is: true}});
  await off.go(at(9, 5)); off.state.settings = {...off.state.settings, apply: {...AUTO, autoConfirmedAt: ''}}; await off.go(at(9, 15)); await off.go(at(9, 25));
  assert.equal(off.state.batches.length, 1, 'Full automation switched off stops the next one');
  const stuck = setup({...DAY, ...ALL}, {jobs: many(8), unstarted: ['J1', 'J2', 'J3'], pro: {is: true}});
  for (const minute of [5, 15, 25]) await stuck.go(at(9, minute));
  assert.equal(stuck.state.batches.length, 1);
});
