// A form a schedule could not read is tried again after 1 day and after 3 more, and only after the 3rd failure the run's report names the job (lib/scheduled-unread.js; owner, 20 Dec 2026: "Only after giving up (Recommended)").
// Fictional jobs on a fake list, clock and form reader: nothing here reaches a site, a person or an AI.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {scheduledLine, scheduledTarget, scheduledWords} from '../../../i18n/scheduled-words.js';
import {createScheduledApply} from '../../../lib/scheduled-apply.js';
import {createScheduledReport} from '../../../lib/scheduled-report.js';
import {runTone} from '../../../renderer/toast-tone.js';

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const job = (n, extra = {}) => ({url: `https://jobs.example.com/${n}`, code: `J${n}`, title: `Role ${n}`, company: 'Example', status: 'unreviewed', stage: 'Kit ready', kit: true, tailored: true, letter: true, fit: 80, ...extra});
const READY = {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, questions: ['Notice period'], match: {missing: [], unjudged: 0, unnamed: 0}};   // words-ok: our own read's fields
const UNREAD = {unreadable: true, why: 'unreadable'}, GONE = {unreadable: true, why: 'posting_gone', answered: 404};

// One install with Apply for me at 9:00, the real report and a form reader that answers `reads[url]`.
function world(jobs, reads = {}, saved = {}) {
  const w = {now: at(1, 8, 30), jobs, reads, checked: [], batches: [], runs: [], logged: [], settings: {setupDone: true, readyToldAt: new Date(at(1, 7)).toISOString(), schedule: {ready: 0, apply: 1},
    apply: {mode: 'auto', chosenAt: new Date(at(1, 7)).toISOString(), autoConfirmedAt: new Date(at(1, 7)).toISOString()}, ...saved}};
  const storage = {settings: () => w.settings, saveSettings: patch => { w.settings = {...w.settings, ...JSON.parse(JSON.stringify(patch))}; }, secret: () => ''};
  const sessions = {list: () => [], get: () => null, record: () => null, byUrl: () => null}, list = async () => { if (w.broken) throw new Error('engine'); return {jobs: w.jobs}; }, clock = () => w.now;
  const step = {askedNow: () => false, storedCheck: async () => null, checkOne: async each => { w.checked.push(each.code); return {kit: {ok: true}, check: w.reads[each.url] || READY, stored: false}; }};
  const report = createScheduledReport(storage, {list, sessions, started: 0, clock, log: (...line) => w.logged.push(line), addRun: run => w.runs.unshift(run), channels: () => []});
  const {check} = createScheduledApply(storage, {applyBatch: async (options, {list: offered}) => { const read = await offered(storage); w.batches.push(read.jobs.map(each => each.code)); return {ok: true, outcomes: []}; },
    readiness: () => step, canQueue: () => ({ok: true}), canRead: () => true, browserMissing: () => false, cloud: () => null, list: async () => ({jobs: w.jobs}), sessions, clock, online: async () => true, log: () => {}, report});
  // The run of that day. -> the jobs whose form was opened.
  w.day = async (day, hour = 9, minute = 3) => { w.now = at(day, hour, minute); w.checked = []; await check(); await report.look(); return w.checked; };
  w.start = check;
  return w;
}
const urlOf = n => job(n).url;

test('a form that could not be read is tried again the next day, then 3 days later, then never; only then the report names the job', async () => {
  const w = world([job(1)], {[urlOf(1)]: UNREAD});
  await w.start();
  assert.deepEqual(await w.day(1), ['J1']);
  assert.deepEqual(await w.day(2, 9, 1), ['J1'], 'the next morning, though 24 hours have not quite passed');
  for (const day of [3, 4]) assert.deepEqual(await w.day(day), []);
  assert.equal(w.runs.length, 0, 'nothing is said while it is still tried');
  assert.deepEqual(await w.day(5), ['J1']);
  assert.deepEqual(w.runs.map(run => run.tally.unread), [[{title: 'Role 1', company: 'Example'}]]);
  const told = w.logged.filter(([, text]) => text === 'scheduled run reported');
  assert.deepEqual(told.map(([, , facts]) => facts.unread), [1]);
  assert.doesNotMatch(JSON.stringify(w.logged), /Role 1|Example/, 'the log, which Send feedback attaches, never names the job');
  for (const day of [6, 9, 20]) assert.deepEqual(await w.day(day), []);
  assert.equal(w.runs.length, 1, 'said once');
});

test('a retry waits behind the jobs not tried yet, inside the 8 checks of a run', async () => {
  const w = world([job(1, {fit: 99}), ...Array.from({length: 8}, (_, n) => job(n + 2))], {[urlOf(1)]: UNREAD});
  await w.start();
  w.jobs = [w.jobs[0]]; await w.day(1);
  w.jobs = [job(1, {fit: 99}), ...Array.from({length: 8}, (_, n) => job(n + 2))];
  for (const each of w.jobs) w.reads[each.url] = UNREAD;
  assert.deepEqual(await w.day(2), ['J2', 'J3', 'J4', 'J5', 'J6', 'J7', 'J8', 'J9']);
});

test('a form that could be read again is taken, and an earlier failure no longer counts', async () => {
  const w = world([job(1)], {[urlOf(1)]: UNREAD});
  await w.start();
  await w.day(1);
  delete w.reads[urlOf(1)];
  await w.day(2);
  assert.deepEqual([w.batches, w.settings.scheduledApply.unread], [[['J1']], []]);
});

test('a job an earlier version set aside gets one more try, and is named when that fails too', async () => {
  const w = world([job(1), job(2)], {[urlOf(1)]: UNREAD, [urlOf(2)]: UNREAD}, {scheduledApply: {unread: [urlOf(1), urlOf(2)]}});
  await w.start();
  assert.deepEqual(await w.day(1), ['J1', 'J2']);
  assert.equal(w.runs[0].tally.unread.length, 2);
  assert.deepEqual(await w.day(8), []);
});

test('a posting that is gone is never tried again and never named', async () => {
  const w = world([job(1)], {[urlOf(1)]: GONE});
  await w.start();
  await w.day(1);
  for (const day of [2, 5, 9]) assert.deepEqual(await w.day(day), []);
  assert.equal(w.runs.length, 0);
});

test('a job the person applied to meanwhile is not named, and a list that cannot be read loses no name', async () => {
  const applied = world([job(1)], {[urlOf(1)]: UNREAD}, {scheduledApply: {unread: [{url: urlOf(1), at: at(1, 0), times: 3}]}});
  await applied.start();
  applied.jobs = [job(1, {stage: 'Applied'})];
  await applied.day(1);
  assert.equal(applied.runs.length, 0);
  const w = world([job(1)], {}, {scheduledApply: {unread: [{url: urlOf(1), at: at(1, 0), times: 3}]}});
  await w.start();
  w.broken = true;
  for (let n = 0; n < 4; n++) await w.day(1);
  w.broken = false;
  await w.day(2);
  assert.deepEqual(w.runs.map(run => run.tally.unread?.length), [1]);
});

test('the words name the jobs, alone or after the other numbers, in 7 languages; alone, a click opens the jobs', () => {
  const unread = [{title: 'Nurse', company: 'Example Clinic'}, {title: 'Cook', company: 'Example Hotel'}];
  assert.deepEqual(scheduledWords({unread}), {title: '2 forms could not be read', body: 'Nurse at Example Clinic, Cook at Example Hotel. Open them to apply yourself.'});
  assert.deepEqual(scheduledWords({sent: 1, unread: unread.slice(0, 1)}), {title: '1 application sent', body: '1 form could not be read: Nurse at Example Clinic. Open it to apply yourself.'});
  assert.equal(scheduledLine({unread}), '2 forms could not be read. Nurse at Example Clinic, Cook at Example Hotel. Open them to apply yourself');
  for (const locale of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) for (const tally of [{unread}, {sent: 2, unread}, {unread: [{title: 'Nurse', company: ''}]}]) {
    const {title, body} = scheduledWords(tally, locale);
    assert.match(body, /Nurse/, locale);
    assert.doesNotMatch(`${title} ${body}`, /[{}]|run[A-Z]|undefined/, locale);
  }
  assert.deepEqual([scheduledTarget({unread}), scheduledTarget({sent: 1, unread})], [{view: 'jobs'}, {view: 'sessions', tab: 'ready'}]);
  assert.deepEqual([runTone({ok: true, tally: {unread}}), runTone({ok: true, tally: {sent: 1, unread}})], ['warn', 'good']);
});
