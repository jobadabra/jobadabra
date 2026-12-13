// The forms a check read whose questions the AI has not compared with the saved answers yet: kept on this Mac with their questions and matched again later, so a busy AI never costs a second form read.
// Why (13 Dec 2026, seen live on 10 real jobs): the one match at the end of a check hung for 5 minutes and failed (502, "Free AI could not answer just now"); the reads were thrown away and three simple forms said "answers not checked" for good.
// Invariants: work in progress only: a judged check lives on the job's record (lib/apply-readiness.js) and leaves this list; a kept form is never a finished check, so no batch, schedule or server takes it (keptCheck, not storedCheck).
// Guard: test/unit/main/apply-readiness.test.js.
import {log as appLog} from './log.js';
import {postingGone} from '../renderer/open-to-apply.js';

/** How long one match may take. One judgment of a form took 49 s on the Claude plan (30 Oct 2026); past this the check ends, and the answer, when it still comes, is kept per question for the next try. */
export const MATCH_LIMIT_MS = 90 * 1000;
const FIRST_WAIT_MS = 5 * 60 * 1000, LONGEST_WAIT_MS = 6 * 60 * 60 * 1000, KEEP = 50;
/** How long a form waits for its match; after two weeks it is read again when asked. */
export const KEEP_MS = 14 * 24 * 60 * 60 * 1000;

/** `match` with a time limit: an AI that has not answered by then is a failed match ({}), said in the log. Takes the matcher; returns one with the same shape. */
export const withinLimit = (match, {ms = MATCH_LIMIT_MS, log = appLog} = {}) => async asked => {
  let timer;
  const late = new Promise(done => { timer = setTimeout(() => { log('apply', 'triage: the question match took too long, it is tried again later', {forms: asked.length}); done({}); }, ms); });
  try { return await Promise.race([match(asked), late]); } finally { clearTimeout(timer); }
};

const listOf = storage => storage.settings?.().pendingMatches || [];
const samePosting = (entry, job) => entry.url === job?.url && entry.posted === String(job?.posted_at || '');

/** A job's read that still waits for its match, as a list row's check ({...read, stored: true}), or null. Takes the job ({url, posted_at}). */
export function pendingCheck(storage, job, now = Date.now()) {
  const entry = listOf(storage).find(each => samePosting(each, job) && now - each.at < KEEP_MS);
  return entry ? {...entry.read, stored: true} : null;
}

/** The list: keep(job, read), drop(url), missed(urls) (their next try comes later and later, at most every 6 hours), of(url), due(). `clock` gives a Date. */
export function createPendingMatch(storage, clock = () => new Date()) {
  const now = () => clock().getTime();
  const write = list => storage.saveSettings?.({pendingMatches: list.filter(entry => now() - entry.at < KEEP_MS).slice(-KEEP)});
  const others = url => listOf(storage).filter(entry => entry.url !== url);
  return {
    keep: (job, read) => write([...others(job.url), {url: job.url, posted: String(job.posted_at || ''), read, at: now(), tries: 0, next: now() + FIRST_WAIT_MS}]),
    drop: url => { if (listOf(storage).some(entry => entry.url === url)) write(others(url)); },
    missed: urls => write(listOf(storage).map(entry => (urls.includes(entry.url) ? {...entry, tries: entry.tries + 1, next: now() + Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 3 ** entry.tries)} : entry))),
    of: url => listOf(storage).find(entry => entry.url === url) || null,
    due: () => listOf(storage).filter(entry => !postingGone(entry.read) && entry.next <= now() && now() - entry.at < KEEP_MS),   // a posting that is gone has nothing to match: it is kept here only while the job has no record
  };
}
