// One record per job of how reliably we applied to it, kept on this computer: what went wrong on the way, as fixed words.
// Why (owner, 23 Dec 2026, via coordinator 27: "Yes, build it (Recommended)"): PostHog's events speak per attempt, so a job filled three times counts three times, and several kinds of our problems were said nowhere.
// Invariants: only the job's random number, whether it needed a step and the listed problem words leave (lib/application-counts.js, with the technical reports). No address, employer, question, answer or session id is written: a job and an attempt are salted hashes. It never throws into its caller. Each flag counts once per job.
import crypto from 'node:crypto';

export const FILE = 'reliability.json';
export const KEEP_DAYS = 120;
const MAX_JOBS = 2000;
const MAX_EARLY = 200;   // sessions with a flag but no outcome yet: far more than are ever open at once, so the oldest dropped is one that never reported, not one still running
/** What can be said of a job. The check kinds (coordinator 27, 23 Dec 2026): false = we asked for a check while none that could be solved was on the page; when it cannot be told, not known. */
export const FLAGS = ['realCheck', 'falseCheck', 'clearedCheck', 'unknownCheck', 'checkBack', 'refused', 'notTaken', 'held', 'corrected', 'clicksDropped'];
// The problems of ours that may leave with the technical reports: a real check, or one we cannot tell, is the site's own.
const SENT = FLAGS.filter(flag => !['realCheck', 'unknownCheck'].includes(flag));
const randomJob = () => Array.from(crypto.randomBytes(16), byte => 'abcdef'[byte % 6]).join('');   // letters only: the report's scrub takes a run of digits for a phone number
const HELD = new Set(['draft-not-read', 'statement-not-saved']);   // our own reasons: an answer of ours the page check would not let through
const NOT_A_STEP = new Set(['ready-to-send', 'cloud']);
const NOT_TAKEN = new Set(['not_kept', 'tries']);   // extension/ladder/control-ending.js: the form did not keep the answer

/** The records of this computer. -> {outcome({session, url, mode, ended, reason, form}), mark(session, flag), list()}; none ever throws. */
export function createReliabilityRecords({storage, version = '', now = Date.now}) {
  const early = new Map();   // session -> flags said before its job was known
  const read = () => {
    try { const saved = JSON.parse(storage.readText(FILE) || ''); if (saved?.salt && saved.jobs) return saved; } catch { /* none yet, or unreadable: started anew */ }
    return {salt: crypto.randomBytes(16).toString('hex'), jobs: {}};
  };
  const data = read();
  const hash = text => crypto.createHash('sha256').update(`${data.salt}\n${text}`).digest('hex').slice(0, 16);
  const save = () => {
    const oldest = now() - KEEP_DAYS * 86_400_000;
    const kept = Object.entries(data.jobs).filter(([, job]) => job.last >= oldest).sort((a, b) => b[1].last - a[1].last).slice(0, MAX_JOBS);
    data.jobs = Object.fromEntries(kept);
    storage.writeText(FILE, JSON.stringify(data));
  };
  const add = (job, flag) => { if (FLAGS.includes(flag) && !job.flags.includes(flag)) job.flags.push(flag); };

  function outcome({session, url, mode, ended, reason = '', form}) {
    const address = String(url || '').split('#')[0];
    if (!session || !address) return;
    const key = hash(address), attempt = hash(session);
    const job = data.jobs[key] ||= {first: now(), last: 0, sessions: [], attempts: 0, steps: 0, flags: []};
    job.id ||= randomJob();
    if (!job.sessions.includes(attempt)) { job.sessions = [...job.sessions, attempt].slice(-5); job.attempts++; }
    Object.assign(job, {last: now(), version, mode, ended, reason});
    if (ended === 'handed' && !NOT_A_STEP.has(reason)) job.steps++;
    if (HELD.has(reason)) add(job, 'held');
    // What the form holds at the hand-over, never a first message about one pick (A243: the option had been taken).
    if (['handed', 'failed'].includes(ended) && form?.reasons?.some(one => NOT_TAKEN.has(one.reason))) add(job, 'notTaken');
    for (const flag of early.get(session) || []) add(job, flag);
    early.delete(session);
    save();
    return {job: job.id, step: job.steps > 0, problems: SENT.filter(flag => job.flags.includes(flag))};
  }
  function mark(session, flag) {
    if (!session || !FLAGS.includes(flag)) return;
    const attempt = hash(session), job = Object.values(data.jobs).find(one => one.sessions.includes(attempt));
    if (!job) { if (early.size >= MAX_EARLY && !early.has(session)) early.delete(early.keys().next().value); early.set(session, [...(early.get(session) || []), flag]); return; }
    if (job.flags.includes(flag)) return;
    add(job, flag);
    save();
  }
  const quietly = work => (...args) => { try { return work(...args); } catch { /* counting never breaks applying */ } };
  return {outcome: quietly(outcome), mark: quietly(mark), list: () => Object.values(data.jobs).map(({sessions, id, ...job}) => ({...job, flags: [...job.flags]}))};
}

let current = null;
/** Starts this app's records (lib/telemetry-handlers.js); until then, in demo mode and in tests every call is a no-op. */
export const startReliabilityRecords = deps => { current = deps ? createReliabilityRecords(deps) : null; };
export const reliability = {outcome: facts => current?.outcome(facts), mark: (session, flag) => current?.mark(session, flag)};
