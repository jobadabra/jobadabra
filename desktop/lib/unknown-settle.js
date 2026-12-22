// A159: a "Was it sent?" that has stood for a day is settled by the app's own evidence, never left to stand: the employer's confirmation in the Gmail check means Sent, a Gmail check that read the mail a day
// after the press and found none means it was not sent. Then the job is the person's again, as after their own "It was not sent" (its session ends, so it can be filled again). Nothing here fills or sends.
// Why (owner, 22 Dec 2026, asked via AskUserQuestion through coordinator 27, after Amboss, Quantexa, Clera and Flink asked it for 1 to 4 days): "check gmail. if no confirmation email. means not sent. so we can
// reset the sessinos. But next time we should have our own/app evidences (logs...)". Every verdict goes to app.log with what it stood on.
// Why (23 Dec 2026, via coordinator 27, after two false alarms on the owner's computer): a question is reported (check sent-unknown-long, once by its session and reason) only when the app cannot settle it, never while it waits for the next Gmail check.
// Invariants:
//   - only an outcome that is still unknown is judged: handed to the person as "check whether it went through", pressed a day ago or more; a page that moved on (Sent, "Not confirmed yet") keeps its place;
//   - "not sent" needs a Gmail check that READ the mail a day or more after the press (settings.lastMailOkAt); with Gmail off or unread the question stays, and only the report goes (stuckWhy says when);
//   - the job is never sent, filled or queued here; a job settled as not sent is left out of both schedules, as the person's own answer does (lib/scheduled-apply.js leaveOut).
// Guard: test/unit/main/unknown-settle.test.js.
import {UNKNOWN} from './after-send.js';
import {awakeSinceWake} from './awake.js';
import {cadence} from './cadence.js';
import {gmailConnected} from './gmail-offer.js';
import {APPLIED} from './server-env.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
/** Gmail is read at least once a day (lib/cadence.js MAIL_HOURS), so twice that without a read is a problem, not a wait. */
export const LATE_MS = 2 * DAY_MS;
// SETTLED_IN_MS: the computer must have been awake this long, so a check that was due while it slept or the app was closed has had its turn.
const START_MS = 60_000, AGAIN_MS = 6 * 60 * 60_000, SETTLED_IN_MS = 60 * 60_000;
// Only these stages are the employer's answer to THIS press. Rejected, Withdrawn and No response can be left from an earlier application to the same job, so they prove nothing either way: the question stays the person's.
const ANSWERED = new Set(['Confirmation received', 'Screening', 'Interview scheduled', 'Interviewing', 'Offer']);

/** When the Submit of this saved run was pressed, if its outcome is still unknown a day later; 0 for any other run. Pure. */
export function oldUnknown(held, now) {
  if (held?.state !== 'needs_user_handoff' || held.reason !== UNKNOWN || held.afterPress === 'moved') return 0;   // words-ok: our own state id
  const at = held.submittedAt || held.handoffAt || 0;
  return at && now - at >= DAY_MS ? at : 0;
}

/** What the evidence says of a press at `pressedAt`: 'sent' (the Gmail check recorded the employer's answer: a confirmation or a later step), 'not-sent' (a Gmail check read the mail a day after the press, no answer), or 'wait' (also for a stage that ended earlier: Rejected, Withdrawn, No response). Pure. */
export function verdictOf({pressedAt, stage, mailOkAt}) {
  if (ANSWERED.has(stage)) return 'sent';
  if (stage !== 'Applied' && APPLIED.has(stage)) return 'wait';
  return mailOkAt - pressedAt >= DAY_MS ? 'not-sent' : 'wait';
}

/** Why the app cannot settle a question that waits (a code of renderer/state-checks.js), or '' while the next Gmail check may still settle it. Pure. */
export function stuckWhy({pressedAt, stage, mailOkAt, gmailOn, awakeFor, now}) {
  if (stage !== 'Applied' && APPLIED.has(stage)) return 'earlier-end';
  if (!gmailOn) return 'gmail-off';
  if (now - Math.max(mailOkAt, pressedAt) < LATE_MS || awakeFor < SETTLED_IN_MS) return '';
  return mailOkAt ? 'gmail-old' : 'gmail-never';
}

const hoursBetween = (from, to) => Math.round((to - from) / 3_600_000);
/** What a verdict stood on, for the app's log. Pure. */
const stoodOn = ({item, pressedAt, stage, mail, now}) => ({session: item.id, hours: hoursBetween(pressedAt, now), stage, after: item.background.afterPress || '', mailReadAfterPress: mail > pressedAt, mailReadHoursAfter: mail > pressedAt ? hoursBetween(pressedAt, mail) : 0});

/**
 * One pass over the open sessions. `deps`: {list() the sessions, stages() -> Map(url -> stage) read only when one is due, mailOkAt() ms of the last Gmail check that read the mail, sent(item), notSent(item),
 * gmailOn() whether Gmail is connected and checked, awakeFor() ms the app has run with the computer awake, report({key, code, seconds, n}) (key: the session; n: hours since Gmail was read), log(text, fields), now,
 * waited: a Set of the sessions whose wait is already in the log, failed: a Map(session -> failures in a row)}. -> [{id, verdict}] of the ones judged. A failure of one job leaves the others; nothing throws.
 */
export async function settleOldUnknowns({list, stages, mailOkAt, gmailOn, awakeFor, sent, notSent, report, log, now = Date.now(), waited = new Set(), failed = new Map()}) {
  const due = list().map(item => ({item, pressedAt: oldUnknown(item.background, now)})).filter(one => one.pressedAt);
  if (!due.length) return [];
  const tell = ({item, pressedAt}, code, more = {}) => report({key: item.id, code, seconds: Math.round((now - pressedAt) / 1000), ...more});
  const fail = one => { const times = (failed.get(one.item.id) || 0) + 1; failed.set(one.item.id, times); if (times > 1) tell(one, 'not-settled'); };   // the first may be a busy store: the next pass tries again
  let known = new Map();
  try { known = await stages(); } catch (error) { log('"Was it sent?" a day old: the jobs could not be read', {error: error.message}); due.forEach(fail); return []; }
  const out = [];
  for (const one of due) {
    const {item, pressedAt} = one, stage = known.get(item.url) || '', mail = mailOkAt(), verdict = verdictOf({pressedAt, stage, mailOkAt: mail});
    try {
      if (verdict === 'sent') await sent(item);
      if (verdict === 'not-sent') await notSent(item);
      if (verdict !== 'wait' || !waited.has(item.id)) log(`"Was it sent?" a day old: ${verdict}`, stoodOn({item, pressedAt, stage, mail, now}));
      if (verdict === 'wait') {
        waited.add(item.id);   // a wait is logged once a start, not at every pass
        const why = stuckWhy({pressedAt, stage, mailOkAt: mail, gmailOn: gmailOn(), awakeFor: awakeFor(), now});
        if (why) tell(one, why, why === 'gmail-old' ? {n: hoursBetween(mail, now)} : {});
      }
      failed.delete(item.id);
      out.push({id: item.id, verdict});
    } catch (error) { log('"Was it sent?" a day old: not settled', {session: item.id, verdict, error: error.message}); fail(one); }
  }
  return out;
}

/** Starts the passes: a minute after the start, every 6 hours (a Gmail that is never read ends no run) and after every run that ended well (a Gmail check among them), one at a time. `deps`: {pipeline, storage, terminals, background(), leaveOut, report, log, connected(), after}. */
export function startUnknownSettle({pipeline, storage, terminals, background, leaveOut, report, log, connected = gmailConnected, after = (run, ms) => setTimeout(run, ms).unref?.()}) {
  let going = null;
  const waited = new Set(), failed = new Map(), startedAt = Date.now();
  const end = async (item, status) => {
    const result = status === 'applied' ? await pipeline.setStatus(storage, item.url, 'applied') : await pipeline.unapply(storage, item.url);
    if (!result?.ok) throw new Error(result?.error || 'the job could not be saved');
    terminals.setOutcome(item.id, status === 'applied' ? 'submitted' : 'not submitted');
    if (status !== 'applied') { await background().notSent(item.url); leaveOut(storage, item.url); }   // after the stage, as the person's own answer (lib/session-handlers.js)
    terminals.remove(item.id);
  };
  const pass = () => (going ||= settleOldUnknowns({
    list: () => terminals.list(), mailOkAt: () => Date.parse(storage.settings().lastMailOkAt || '') || 0, report, waited, failed, log: (text, fields) => log('apply', text, fields),
    gmailOn: () => connected() && cadence(storage.settings()).mail > 0, awakeFor: () => Math.min(Date.now() - startedAt, awakeSinceWake()),
    stages: async () => new Map((await pipeline.jobs(storage, 5000)).jobs.map(job => [job.url, job.stage || ''])),
    sent: item => end(item, 'applied'), notSent: item => end(item, 'not-sent'),
  }).finally(() => { going = null; }));
  const again = () => { pass(); after(again, AGAIN_MS); };
  after(again, START_MS);
  pipeline?.onRunEnd?.(({code}) => { if (code === 0) pass(); });   // ?.: a test that registers the handlers alone has no pipeline
  return pass;
}
