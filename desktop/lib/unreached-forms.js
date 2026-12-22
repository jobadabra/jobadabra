// Ends a form session left on "Can't reach form" for 2 hours: the session ends as not submitted, the job goes back to Kit ready, one toast says so, and its tab stays open.
// Owner, 17 Dec 2026 (asked: "End after 2 h (Recommended)"), after an Ashby session sat on "Can't reach form" for 4 h 37 min with nothing ending it.
// Also ends a form session whose Chrome tab is gone (owner, 17 Dec 2026, asked: "End them (Recommended)"): a batch's ten sessions sat in "Applying now" all
// day after their tabs went with a restart. Gone is proved, never guessed: no report from its page (every 2 s while open) for 30 min while the app watched.
// Guards: test/unit/main/unreached-forms.test.js, test/unit/main/gone-forms.test.js.
import * as terminals from './terminals.js';
import * as pipeline from './pipeline.js';
import * as review from './review.js';
import * as engine from './store/engine.js';
import {extensionHeard} from './server.js';
import {t} from '../i18n/server-notices.js';
import {jobName} from './server-hooks.js';
import {isTwin} from './twin.js';

export const UNREACHED_AFTER_MS = 2 * 60 * 60 * 1000;
export const GONE_AFTER_MS = 30 * 60 * 1000;
const LOOK_EVERY_MS = 60 * 1000;
const HEARD_MS = 90 * 1000;   // the extension's tab report comes every 30 s: older than this, nothing is known about tabs

/** The sessions to end now: a form session (not the hidden browser's) still on 'no-form', with no outcome, stuck since UNREACHED_AFTER_MS or longer. Pure. */
export const unreached = (sessions, now = Date.now()) => sessions.filter(item => item.kind === 'form' && !item.background && item.stuck === 'no-form' && !item.outcome
  && item.stuckAt && now - Date.parse(item.stuckAt) >= UNREACHED_AFTER_MS);

/**
 * The form sessions whose tab is gone: not the hidden browser's, no outcome, the tab not known open, and no report from the page, nor a start, since
 * GONE_AFTER_MS while the app watched. look: {now, watched (when the app began watching without a break; null: not watching), open(id) -> true|false|null,
 * reportedAt(id) -> ms}. Pure.
 */
export const tabGone = (sessions, {now, watched, open, reportedAt}) => watched == null ? [] : sessions.filter(item => item.kind === 'form' && !item.background
  && !item.outcome && !item.endedAt && open(item.id) !== true && now - Math.max(watched, reportedAt(item.id) || 0, Date.parse(item.startedAt) || 0) >= GONE_AFTER_MS);

/** Since when the app has watched the tabs without a break: kept while the extension is heard at each look, a minute apart; started again after a gap
 * (the Mac slept, the app was closed); null while the extension is not heard. Pure. */
export function watchedSince(since, {now, heard, lastLook}) {
  if (!heard) return null;
  return since == null || now - lastLook > 3 * LOOK_EVERY_MS ? now : since;
}

// One toast for the sessions a look ended because their tab was gone: the job by name when one, the count when more.
const goneToast = items => items.length === 1
  ? {title: t('serverNotice.goneTitleOne'), body: t('serverNotice.goneBodyOne', {job: jobName(items[0])}), target: {view: 'jobs', job: items[0].url}, tone: 'warn'}
  : {title: t('serverNotice.goneTitleMany', {count: items.length}), body: t('serverNotice.goneBodyMany'), target: {view: 'jobs'}, tone: 'warn'};

// Ends one session: its job back to Kit ready first; a failed write leaves the session as it was, for the next look. -> ended?
async function endOne(item, {unapply, end, log}, why) {
  const reset = await unapply(item.url).catch(error => ({ok: false, error: error.message}));
  if (!reset?.ok) { log(`${why}: the job could not go back to Kit ready, tried again later`, {id: item.id, error: reset?.error}); return false; }
  end(item.id);
  log(`${why}: session ended, job back to Kit ready`, {id: item.id});
  return true;
}

/**
 * One look: ends each unreached session (the job's stage first: a failed write leaves the session as it was, for the next look).
 * Then each session whose tab is gone (tabGone, with `gone` as its look; none without one), with one toast for the lot.
 * deps: {list() -> sessions, unapply(url) -> {ok}, end(id), toast({title, body, target, tone}), log(message, extra), now(), gone}. -> how many ended.
 */
export async function endUnreached({list = terminals.list, unapply, end, toast = () => {}, log = () => {}, now = Date.now, gone = null} = {}) {
  const steps = {unapply, end, log};
  let ended = 0;
  for (const item of unreached(list(), now())) {
    if (!await endOne(item, steps, 'form not reached in 2 h')) continue;
    toast({title: t('serverNotice.unreachedTitle'), body: t('serverNotice.unreachedBody', {job: jobName(item)}), target: {view: 'jobs', job: item.url}, tone: 'warn'});
    ended += 1;
  }
  const closed = [];
  for (const item of gone ? tabGone(list(), gone) : []) if (await endOne(item, steps, 'form tab gone for 30 min')) closed.push(item);
  if (closed.length) toast(goneToast(closed));
  return ended + closed.length;
}

/** A posting its page called closed or gone (lib/session-flow.js): the job's stage Closed (never over a real application stage), then the session
 * ends as not submitted, with one toast. deps: {close(url) -> {ok}, end(id), toast(notice), log(message, extra)}. -> ended? */
export async function endClosedPosting(item, {close, end, toast = () => {}, log = () => {}}) {
  const closed = await close(item.url).catch(error => ({ok: false, error: error.message}));
  if (!closed?.ok) log('posting closed: the job could not be marked Closed; the session ends anyway', {id: item.id, error: closed?.error});
  end(item.id);
  toast({title: t('serverNotice.closedTitle'), body: t('serverNotice.closedBody', {job: jobName(item)}), target: {view: 'jobs', job: item.url}, tone: 'warn'});
  log('posting closed: session ended', {id: item.id, stage: closed?.stage || ''});
  return true;
}

/** The app's end of a closed posting (session-flow's postingClosed): nothing in a demo or a twin. -> item => Promise. */
export function closedPostingEnder({DEMO = false, storage, toWindow, log}) {
  if (DEMO || isTwin()) return () => Promise.resolve(false);
  return item => endClosedPosting(item, {close: url => pipeline.closePosting(storage, url, engine.call), end: id => { terminals.setOutcome(id, 'not submitted'); terminals.remove(id); },
    toast: notice => toWindow('toast', notice), log: (message, extra) => log('sessions', message, extra)}).catch(() => false);
}

/** Starts the look every minute in the app; nothing in a demo or a twin (lib/twin.js). -> stop(). */
export function watchUnreached({DEMO = false, storage, toWindow, log}) {
  if (DEMO || isTwin()) return () => {};
  let watched = null, lastLook = 0;
  const look = () => {
    const now = Date.now(), heard = extensionHeard();
    watched = watchedSince(watched, {now, heard: !!heard && now - heard.at < HEARD_MS, lastLook});
    lastLook = now;
    return endUnreached({unapply: url => pipeline.unapply(storage, url), end: id => { terminals.setOutcome(id, 'not submitted'); terminals.remove(id); },
      gone: {now, watched, open: review.tabOpen, reportedAt: review.reportedAt},
      toast: notice => toWindow('toast', notice), log: (message, extra) => log('sessions', message, extra)}).catch(() => 0);
  };
  const timer = setInterval(look, LOOK_EVERY_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
