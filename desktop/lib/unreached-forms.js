// Ends a form session left on "Can't reach form" for 2 hours: the session ends as not submitted, the job goes back to Kit ready, one toast says so, and its tab stays open.
// Owner, 17 Dec 2026 (asked: "End after 2 h (Recommended)"), after an Ashby session sat on "Can't reach form" for 4 h 37 min with nothing ending it.
// Guard: test/unit/main/unreached-forms.test.js.
import * as terminals from './terminals.js';
import * as pipeline from './pipeline.js';
import {t} from '../i18n/server-notices.js';
import {jobName} from './server-hooks.js';
import {isTwin} from './twin.js';

export const UNREACHED_AFTER_MS = 2 * 60 * 60 * 1000;
const LOOK_EVERY_MS = 10 * 60 * 1000;

/** The sessions to end now: a form session (not the hidden browser's) still on 'no-form', with no outcome, stuck since UNREACHED_AFTER_MS or longer. Pure. */
export const unreached = (sessions, now = Date.now()) => sessions.filter(item => item.kind === 'form' && !item.background && item.stuck === 'no-form' && !item.outcome
  && item.stuckAt && now - Date.parse(item.stuckAt) >= UNREACHED_AFTER_MS);

/**
 * One look: ends each unreached session (the job's stage first: a failed write leaves the session as it was, for the next look).
 * deps: {list() -> sessions, unapply(url) -> {ok}, end(id), toast({title, body, target, tone}), log(message, extra), now()}. -> how many ended.
 */
export async function endUnreached({list = terminals.list, unapply, end, toast = () => {}, log = () => {}, now = Date.now} = {}) {
  let ended = 0;
  for (const item of unreached(list(), now())) {
    const reset = await unapply(item.url).catch(error => ({ok: false, error: error.message}));
    if (!reset?.ok) { log('form not reached in 2 h: the job could not go back to Kit ready, tried again later', {id: item.id, error: reset?.error}); continue; }
    end(item.id);
    toast({title: t('serverNotice.unreachedTitle'), body: t('serverNotice.unreachedBody', {job: jobName(item)}), target: {view: 'jobs'}, tone: 'warn'});
    log('form not reached in 2 h: session ended, job back to Kit ready', {id: item.id});
    ended += 1;
  }
  return ended;
}

/** Starts the look every 10 minutes in the app; nothing in a demo or a twin (lib/twin.js). -> stop(). */
export function watchUnreached({DEMO = false, storage, toWindow, log}) {
  if (DEMO || isTwin()) return () => {};
  const look = () => endUnreached({unapply: url => pipeline.unapply(storage, url), end: id => { terminals.setOutcome(id, 'not submitted'); terminals.remove(id); },
    toast: notice => toWindow('toast', notice), log: (message, extra) => log('sessions', message, extra)}).catch(() => 0);
  const timer = setInterval(look, LOOK_EVERY_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
