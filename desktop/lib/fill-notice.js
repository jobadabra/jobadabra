// The "Form filled" notice, worded from the fill's outcome (renderer/fill-outcome.js): the same count the Applying card shows, never the raw tally.
import {fillOutcome} from '../renderer/fill-outcome.js';
import {t} from '../i18n/server-notices.js';
import {OWN_STEPS} from './background-apply-words.js';

export const STATE_WAIT_MS = 4000;   // the panel reports a moment after the fill ends: its count is the one the Applying card shows
let waitMs = STATE_WAIT_MS;
export const _waitMs = ms => { waitMs = ms; };   // tests

const waiters = new Map();   // session id → resolvers waiting for its next panel report
let review = {allStates: () => [], reportedAt: () => 0};   // lib/review.js, given at start-up (watchReview): importing it here closes an import cycle

/**
 * Starts reading the panel's reports (lib/ext-server-handlers.js passes lib/review.js); until then a notice has only the tally.
 * @param {{onState: Function, allStates: Function, reportedAt: Function}} source
 */
export function watchReview(source) {
  review = source;
  source.onState(state => { for (const done of waiters.get(state.id) || []) done(state); waiters.delete(state.id); });
}
const lastState = id => review.allStates().find(state => state.id === id) || null;
// The last state when the panel reported since the fill ended (unchanged); else none: a report from before the fill decides nothing, not even
// an account page (the session's own account step still does, fillOutcome) (Claude review, #4834).
function currentState(id, since) {
  return review.reportedAt(id) >= since ? lastState(id) : null;
}

/**
 * The panel's next report for a session; after `ms`, its last one if the panel reported since (unchanged), else no counts (the tally words it).
 * @param {string} id the application session
 * @param {number} [ms]
 * @returns {Promise<object|null>}
 */
export function stateSoon(id, ms = waitMs) {
  if (!id) return Promise.resolve(null);
  const askedAt = Date.now();
  return new Promise(resolve => {
    const timer = setTimeout(() => { waiters.set(id, (waiters.get(id) || []).filter(fn => fn !== settle)); resolve(currentState(id, askedAt)); }, ms);
    const settle = state => { clearTimeout(timer); resolve(state); };
    waiters.set(id, [...(waiters.get(id) || []), settle]);
  });
}

/**
 * Who the notice is about: the job, else the session's own title and company, else "this job".
 * @param {{title?: string, company?: string}|null} job
 * @param {{title?: string, company?: string}|null} session
 * @returns {string}
 */
export function noticeName(job, session) {
  const of = item => [item?.title, item?.company].map(text => String(text || '').trim()).filter(Boolean).join(' · ');
  return of(job) || of(session) || t('serverNotice.thisJob');
}

/** `sentence` about one application, its job and company first; the sentence alone when neither is known. */
export function namedNotice(item, sentence) {
  return item?.title || item?.company ? `${noticeName(null, item)}: ${sentence}` : sentence;
}

/**
 * The name a toast leads with: the employer, else the job's title, else "Application"; never "this job" (owner, 0.9.93).
 * @param {{title?: string, company?: string}|null} job
 * @param {{title?: string, company?: string}|null} [session]
 * @returns {string}
 */
export function employerOf(job, session = null) {
  return [job?.company, session?.company, job?.title, session?.title].map(text => String(text || '').trim()).find(Boolean) || t('serverNotice.application');
}

/**
 * The notice for a finished fill: two short lines at most, the employer with its state and one link (owner, 0.9.93: "too much text in this toast notification").
 * @param {{event?: object, state?: object|null, session?: object|null, name: string}} input `name`: the employer (employerOf)
 * @returns {{title: string, body: '', step: string, tone: 'good'|'warn'}} `step`: the link's words
 */
export function fillNotice({event = null, state = null, session = null, name}) {
  const outcome = fillOutcome({event, state, session});
  const employer = name, said = (title, step, tone = 'warn') => ({title: t(`serverNotice.${title}`, {employer}), body: '', step: t(`serverNotice.${step}`), tone});
  if (outcome.kind === 'signin') return said('fillSigninTitle', 'stepSignIn');
  if (outcome.kind === 'none') return said('fillNoneTitle', 'stepOpen');
  if (outcome.kind === 'done') return said('fillDoneTitle', 'stepReview', 'good');
  return said('fillLeftTitle', 'stepAnswer');   // no number: the drawer's counts what the live page shows empty, which this process cannot see (A181)
}

/**
 * The application session a finished fill is about. A191 (the owner's live 0.9.95): a form reopened after a restart stood on another address than its job, so the address alone found nothing and
 * the toast named "Application" and opened the list. The tab's own session comes first, then the tab the panel reports from, then the job's address.
 * @param {{session?: string, tab?: number}} event
 * @param {Array<{id: string}>} sessions
 * @param {() => string} byAddress the session of the job's address (server-pages.js sessionOfJob)
 */
export function noticeSession(event, sessions, byAddress) {
  const known = id => (id ? sessions.find(item => item.id === id) || null : null);
  const own = known(String(event?.session || '')) || known(review.sessionOfTab?.(event?.tab));
  if (own) return own;
  const id = byAddress();
  return id ? known(id) || {id} : null;
}

/** Our own reopening after a restart is not news (A191): this session was already told these words. `items`: the bell's history. */
export function saidBefore(session, title, items) {
  const reopened = !!session?.background?.restored;   // the card the controller writes (background-apply-controller.js cache)
  return reopened && items.some(item => item.title === title && item.target?.session === session.id);
}


// Why (A220, seen live 23 Dec 2026): the fill ends a moment before the page is judged, so this notice said "answers needed" for a form that only had the site's check, then the run said the check.
/** Whether the background run announces this form's steps itself; not once the person has taken the form to their own window. */
export const controllerSpeaks = session => !!session?.background && !OWN_STEPS.has(session.background.reason);

/** Where the fill notice leads: its application, else its job, else Applying (a warning there opens Needs you, targets.js forTone). */
export function noticeTarget(id, job) {
  if (id) return {view: 'sessions', session: id};
  const key = job?.code || job?.url;
  return key ? {view: 'jobs', job: key} : {view: 'sessions'};
}
