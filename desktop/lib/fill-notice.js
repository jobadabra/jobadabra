// The "Form filled" notice, worded from the fill's outcome (renderer/fill-outcome.js): the same count the Applying card shows, never the raw tally.
import {fillOutcome} from '../renderer/fill-outcome.js';
import {t} from '../i18n/server-notices.js';
import * as review from './review.js';

const NAMES_SHOWN = 2;
export const STATE_WAIT_MS = 4000;   // the panel reports a moment after the fill ends: its count is the one the Applying card shows
let waitMs = STATE_WAIT_MS;
export const _waitMs = ms => { waitMs = ms; };   // tests

const waiters = new Map();   // session id → resolvers waiting for its next panel report
review.onState(state => { for (const done of waiters.get(state.id) || []) done(state); waiters.delete(state.id); });
const lastState = id => review.allStates().find(state => state.id === id) || null;

/**
 * The panel's next report for a session, or its last one after `ms` (none when it never reported).
 * @param {string} id the application session
 * @param {number} [ms]
 * @returns {Promise<object|null>}
 */
export function stateSoon(id, ms = waitMs) {
  if (!id) return Promise.resolve(null);
  return new Promise(resolve => {
    const timer = setTimeout(() => { waiters.set(id, (waiters.get(id) || []).filter(fn => fn !== settle)); resolve(lastState(id)); }, ms);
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

/**
 * The notice for a finished fill.
 * @param {{event?: object, state?: object|null, session?: object|null, name: string}} input
 * @returns {{title: string, body: string, tone: 'good'|'warn'}}
 */
export function fillNotice({event = null, state = null, session = null, name}) {
  const outcome = fillOutcome({event, state, session});
  const job = name, {done, total, count} = outcome;
  if (outcome.kind === 'signin') return {title: t('serverNotice.fillSigninTitle'), body: t('serverNotice.fillSigninBody', {job}), tone: 'warn'};
  if (outcome.kind === 'none') return {title: t('serverNotice.fillNoneTitle'), body: t('serverNotice.fillNoneBody', {job}), tone: 'warn'};
  if (outcome.kind === 'done') return {title: t('serverNotice.fillDoneTitle'), body: t('serverNotice.fillAllBody', {job, done, total}), tone: 'good'};
  const more = outcome.names.length > NAMES_SHOWN ? t('serverNotice.fillMore', {count: outcome.names.length - NAMES_SHOWN}) : '';
  const body = outcome.names.length
    ? t('serverNotice.fillLeftNamed', {job, count, done, total, names: outcome.names.slice(0, NAMES_SHOWN).join(', ') + more})
    : t('serverNotice.fillLeftUnnamed', {job, count, done, total});
  return {title: t('serverNotice.fillLeftTitle'), body, tone: 'warn'};
}
