// The bell's four rules (owner, 22 Dec 2026): one line per application, a line that no longer holds is read, the same words in a row once, an employer on every application line. Guard: test/unit/main/notice-rules.test.js.
import {jobAddress, sameJob} from '../renderer/same-job.js';
import * as terminals from './terminals.js';
import {recall} from './view-cache.js';

const SENT_STATUS = new Set(['applied', 'dismissed']);
const UNANSWERED = 'submission_outcome_unknown';

// The job list only adds to what a line says: one that cannot be read never costs the bell its line.
function lastJobs(storage) {
  try { return recall(storage, 'jobs')?.result?.jobs || []; } catch { return []; }
}

/** What the app knows about its applications now: the sessions and the last job list (both already on this computer). */
export const worldOf = (storage, sessions = terminals.list()) => ({sessions, jobs: lastJobs(storage)});

// The application a line is about: {key, session, job} or null for a search, Gmail, Insight…
function applicationOf(target, {sessions, jobs}) {
  const {session: id, job: named} = target || {};
  if (!id && !named) return null;
  const session = sessions.find(each => each.id === id);
  const address = named || session?.url || '';
  const job = address ? jobs.find(each => each.code === address || (each.url && sameJob(each.url, address))) : null;
  const url = job?.url || address;
  return {key: url ? jobAddress(url) || url : `session:${id}`, job, id, session: session || sessions.findLast(each => url && sameJob(each.url, url))};
}

// Sent, dismissed or removed. An open "did it go?" keeps its line unread.
function over({session, job, id}) {
  if (session && !session.outcome && session.background?.reason === UNANSWERED) return false;
  if (session?.outcome === 'submitted' || session?.background?.state === 'receipt_confirmed') return true;
  return SENT_STATUS.has(job?.status) || job?.stage === 'Dismissed' || (!!id && !session);
}

function named(item, {session, job}) {
  const employer = String(session?.company || job?.company || '').trim();
  if (!employer || `${item.title} ${item.body}`.toLowerCase().includes(employer.toLowerCase())) return item;
  return {...item, title: `${employer}: ${item.title}`};
}

/** The lines (newest first) as the bell keeps them: of each application the newest, the same words next to each other once, each application line with its employer. */
export function onePerApplication(items, world) {
  const seen = new Set(), kept = [];
  for (const item of items) {
    const about = applicationOf(item.target, world);
    if (about) {
      if (seen.has(about.key)) continue;
      seen.add(about.key);
      kept.push(named(item, about));
    } else if (!(kept.at(-1)?.title === item.title && kept.at(-1)?.body === item.body)) kept.push(item);
  }
  return kept;
}

/** Whether the line's application is over by now. */
export function isOver(item, world) {
  const about = applicationOf(item.target, world);
  return !!about && over(about);
}

/** onePerApplication, and a line that was not about a finished application when it was said (`over`) is read once it is. News of success ('good') stays news. */
export const settled = (items, world) => onePerApplication(items, world).map(item => (!item.read && !item.over && item.tone !== 'good' && isOver(item, world) ? {...item, read: true} : item));
