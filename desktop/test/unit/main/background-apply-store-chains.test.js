// The background Apply store keeps one chain per job: other jobs' steps run beside a slow one, a job's own steps never interleave, and presses stay one at a time.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const NOW = Date.parse('2026-12-18T16:19:00Z');
const JOBS = Array.from({length: 7}, (_, i) => ({id: `job-${i}`, url: `https://jobs.example.test/${i}`, stage: 'Kit ready'}));
// A fake store whose every call waits for `release()`: what is in flight at once is what the chains let run together.
function gated() {
  const sections = new Map(JOBS.map(job => [job.id, JSON.stringify({version: 1, session: `s-${job.id}`, mode: 'fill', state: 'ready_for_review', owner: 'b', manualOverride: false, queuedAt: NOW})]));
  const waiting = [], log = [];
  const call = (_s, entity, method, args) => new Promise(resolve => waiting.push(() => {
    log.push(`${method}:${args.app_id || args.url}`);
    if (method === 'get') return resolve(JOBS.find(job => job.url === args.url) || null);
    if (method === 'section') return resolve(sections.get(args.app_id) || '');
    if (method === 'set_section') { sections.set(args.app_id, args.markdown); return resolve(null); }
    resolve(entity === 'events' ? [] : null);
  }));
  const release = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); const now = waiting.splice(0); now.forEach(go => go()); for (let i = 0; i < 20; i++) await Promise.resolve(); return now.length; };
  return {call, waiting, release, log, sections};
}
const make = call => createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW});
// Releases rounds until `promise` settles -> its value, or PENDING when 40 rounds were not enough (a step stuck behind another job's write).
const PENDING = {pending: true};
const settle = async (rig, promise) => { let done = false; promise.then(() => { done = true; }, () => { done = true; }); for (let i = 0; i < 40 && !done; i++) await rig.release(); return done ? promise : PENDING; };

test('7 kept forms reopen side by side, at most 3 store calls at once, not one job after another', async () => {
  const rig = gated(), store = make(rig.call);
  const all = Promise.all(JOBS.map(job => store.restore(job.url, `s-${job.id}`)));
  const rounds = [];
  for (let n = await rig.release(); n; n = await rig.release()) rounds.push(n);
  assert.equal(Math.max(...rounds), 3, 'at most 3 store calls at once (a Notion store paces every process together), never one job after another');
  assert.ok(rounds.length <= 10, `28 calls (one asks for an earlier press) in ${rounds.length} rounds of up to 3, not 28 in a row`);
  const restored = await all;
  assert.deepEqual(restored.map(state => state.state), Array(7).fill('queued'));
});

test("the browser's poll answers while another job's long write is still running", async () => {
  const rig = gated(), store = make(rig.call);
  const slow = store.restore(JOBS[0].url, 's-job-0');
  await rig.release(); await rig.release();   // job 0 is now writing; that write never finishes during the poll
  const held = rig.waiting.splice(0);
  assert.equal(held.length, 1);
  const poll = await settle(rig, store.claim(JOBS[1].url, 's-job-1', 'b'));
  held[0](); await settle(rig, slow);
  assert.equal(poll.ok, true, 'job 1 answered with job 0 still writing');
});

test("one job's steps never interleave: the second waits until the first wrote", async () => {
  const rig = gated(), store = make(rig.call);
  const first = store.handoff(JOBS[2].url, 's-job-2', 'b', 'stopped');
  const second = store.restore(JOBS[2].url, 's-job-2');
  await settle(rig, Promise.all([first, second]));
  const mine = rig.log.filter(line => line.endsWith('job-2'));
  assert.deepEqual(mine, ['section:job-2', 'set_section:job-2', 'section:job-2'], 'read, write, then the next read: never two reads before a write');
});

test('presses stay one at a time across jobs (the LinkedIn turn counts them all)', async () => {
  const rig = gated(), store = make(rig.call);
  const proof = {answer: 'ready', step: 'final', requiredComplete: true, safe: true, pageCurrent: true, botCheck: false, signature: 'x'};
  const a = store.reserve(JOBS[3].url, 's-job-3', 'b', proof, {auto: {}}), b = store.reserve(JOBS[4].url, 's-job-4', 'b', proof, {auto: {}});
  await rig.release();   // both look-ups
  assert.equal(await rig.release(), 1, 'only the first press reads its state; the second waits for it');
  await settle(rig, Promise.all([a, b]));
});

test("two jobs' writes in parallel both land: each writes only its own record", async () => {
  const rig = gated(), store = make(rig.call);
  await settle(rig, Promise.all([store.handoff(JOBS[5].url, 's-job-5', 'b', 'stopped'), store.handoff(JOBS[6].url, 's-job-6', 'b', 'stopped')]));
  assert.deepEqual([5, 6].map(i => JSON.parse(rig.sections.get(`job-${i}`)).reason), ['stopped', 'stopped']);
});
