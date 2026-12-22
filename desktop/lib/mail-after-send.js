// One Gmail check a few minutes after applications are sent, so an employer's confirmation shows without waiting for the day's check (A182).
// Why (owner, 22 Dec 2026, via coordinator 27): "do a manual gmail check after 3 minutes after an application was sent", and few calls (each is charged): one check per group of sends,
// 3 minutes after the last and at most 10 after the first; none when a check already read the mail since, or a scheduled one is due within 10 minutes; no second try.
// The group is kept in settings (mailAfterSend), so a restart inside those minutes keeps it. Guard: test/unit/main/mail-after-send.test.js.
import {cadence} from './cadence.js';
import {gmailConnected} from './gmail-offer.js';
import {log as appLog} from './log.js';
import {nextMailAt} from './schedule.js';
import {isTwin} from './twin.js';

export const AFTER_MS = 3 * 60000, MOST_MS = 10 * 60000, NEAR_MS = 10 * 60000, STALE_MS = 60 * 60000, BUSY_MS = 30000, START_MS = 60000;
const CONFIRMED = /Application received/;   // the check's own words for a recorded confirmation (src/ai/mail_lines.py)
let active = null;

/** An application was sent (lib/server-env.js markApplied). Nothing where no check was started: a twin, a demo, a test. */
export const applicationSent = () => active?.sent();

/** -> when the group {first, last} (ms of its first and last send) is due its check (ms). */
export const dueAt = group => Math.min(group.last + AFTER_MS, group.first + MOST_MS);

/** -> why this group gets no check, or '' when it does. */
export function skipWhy(settings, group, now, {connected = gmailConnected, tracking = () => true} = {}) {
  if (now - group.last > STALE_MS) return 'too long ago';
  if (!settings.setupDone || settings.cloud?.repo || !cadence(settings).mail) return 'Gmail checks are off';
  if (!connected() || !tracking()) return 'Gmail is not connected';
  if (Date.parse(settings.lastMailOkAt || 0) >= group.last + AFTER_MS) return 'a check already read the mail since';
  const next = nextMailAt(settings, now);
  return next != null && next <= now + NEAR_MS ? 'a scheduled check is due' : '';
}

/** -> the app's own check() and busy() for startMailAfterSend: the ordinary Gmail check, narrowed to mail since the last one, and whether anything runs or waits. */
export const mailAfterSendParts = (storage, {pipeline, log, notionGate}) => ({
  check: () => pipeline.checkMail(storage, log, 'schedule', {sinceLast: true}),
  busy: () => !!pipeline.running() || pipeline.queued().length > 0,
  tracking: () => notionGate.tracking(storage),
  twin: isTwin,   // a twin runs nothing by itself (lib/twin.js)
});

/**
 * check(): runs the ordinary Gmail check -> {ok, run}. busy(): a search or a check is running or waiting; then this waits.
 * connected(), tracking(): whether Gmail and the store are there. -> {sent, stop}
 */
export function startMailAfterSend(storage, {check, busy, connected = gmailConnected, tracking = () => true, twin = () => false, clock = Date.now, log = appLog,
  timers = {set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id)}}) {
  if (twin()) return {sent() {}, stop() {}};
  let timer = null, checking = false;
  const group = () => storage.settings().mailAfterSend || null;
  const keep = value => storage.saveSettings({mailAfterSend: value});
  const arm = (least = 0) => {
    timers.clear(timer);
    const waiting = group();
    if (waiting && !checking) timer = timers.set(fire, Math.max(least, dueAt(waiting) - clock()));
  };
  async function fire() {
    const waiting = group();
    if (!waiting || checking) return;
    if (clock() < dueAt(waiting)) return arm();
    if (busy()) { timer = timers.set(fire, BUSY_MS); return; }
    const why = skipWhy(storage.settings(), waiting, clock(), {connected, tracking});
    if (why) { log('mail', `no check after the sent applications: ${why}`); keep(null); return; }
    checking = true;
    try {
      const {ok, run} = await check();
      const mails = Number(/Mail: (\d+) new/.exec(run?.summary || '')?.[1] || 0);
      log('mail', 'checked after applications were sent', {minutes: Math.round((clock() - waiting.last) / 60000), ok: !!ok, mails, confirmation: (run?.updates || []).some(line => CONFIRMED.test(line))});
    } catch (error) {
      log('mail', `check after the sent applications failed: ${String(error?.message || error).slice(0, 120)}`);
    } finally {
      checking = false;
      if (group()?.last === waiting.last) keep(null);   // one check, whatever it found; a send made meanwhile is a group of its own
      arm();
    }
  }
  function sent() {
    const now = clock(), waiting = group();
    keep(waiting && !checking && now - waiting.last <= STALE_MS ? {first: waiting.first, last: now} : {first: now, last: now});
    arm();
  }
  arm(START_MS);   // a group kept from before a restart: after the start's own due check has queued
  active = {sent, stop: () => { timers.clear(timer); active = null; }};
  return active;
}
