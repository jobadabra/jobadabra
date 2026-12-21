// A159: a "Was it sent?" that has stood for a day is settled by the app's own evidence, never left to stand: the employer's confirmation in the Gmail check means Sent, a Gmail check that read the mail a day
// after the press and found none means it was not sent. Then the job is the person's again, as after their own "It was not sent" (its session ends, so it can be filled again). Nothing here fills or sends.
// Why (owner, 22 Dec 2026, asked via AskUserQuestion through coordinator 27, after Amboss, Quantexa, Clera and Flink asked it for 1 to 4 days): "check gmail. if no confirmation email. means not sent. so we can
// reset the sessinos. But next time we should have our own/app evidences (logs...)". Every verdict goes to app.log with what it stood on, and a question a day old is reported once (check sent-unknown-long).
// Invariants:
//   - only an outcome that is still unknown is judged: handed to the person as "check whether it went through", pressed a day ago or more; a page that moved on (Sent, "Not confirmed yet") keeps its place;
//   - "not sent" needs a Gmail check that READ the mail a day or more after the press (settings.lastMailOkAt); with Gmail off or unread the question stays, and only the report goes;
//   - the job is never sent, filled or queued here; a job settled as not sent is left out of both schedules, as the person's own answer does (lib/scheduled-apply.js leaveOut).
// Guard: test/unit/main/unknown-settle.test.js.
import {UNKNOWN} from './after-send.js';
import {APPLIED} from './server-env.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
const START_MS = 60_000;

/** When the Submit of this saved run was pressed, if its outcome is still unknown a day later; 0 for any other run. Pure. */
export function oldUnknown(held, now) {
  if (held?.state !== 'needs_user_handoff' || held.reason !== UNKNOWN || held.afterPress === 'moved') return 0;   // words-ok: our own state id
  const at = held.submittedAt || held.handoffAt || 0;
  return at && now - at >= DAY_MS ? at : 0;
}

/** What the evidence says of a press at `pressedAt`: 'sent' (the Gmail check recorded the employer's answer: the job's stage is past Applied), 'not-sent' (a Gmail check read the mail a day after the press, no answer), or 'wait'. Pure. */
export function verdictOf({pressedAt, stage, mailOkAt}) {
  if (stage !== 'Applied' && APPLIED.has(stage)) return 'sent';
  return mailOkAt - pressedAt >= DAY_MS ? 'not-sent' : 'wait';
}

/**
 * One pass over the open sessions. `deps`: {list() the sessions, stages() -> Map(url -> stage) read only when one is due, mailOkAt() ms of the last Gmail check that read the mail, sent(item), notSent(item),
 * report({seconds}), log(text, fields), now}. -> [{id, verdict}] of the ones judged. A failure of one job leaves the others; nothing throws.
 */
export async function settleOldUnknowns({list, stages, mailOkAt, sent, notSent, report, log, now = Date.now()}) {
  const due = list().map(item => ({item, pressedAt: oldUnknown(item.background, now)})).filter(one => one.pressedAt);
  if (!due.length) return [];
  let known = new Map();
  try { known = await stages(); } catch (error) { log('"Was it sent?" a day old: the jobs could not be read', {error: error.message}); return []; }
  const out = [];
  for (const {item, pressedAt} of due) {
    const stage = known.get(item.url) || '', mail = mailOkAt(), verdict = verdictOf({pressedAt, stage, mailOkAt: mail}), hours = Math.round((now - pressedAt) / 3_600_000);
    try {
      report({seconds: Math.round((now - pressedAt) / 1000)});
      if (verdict === 'sent') await sent(item);
      if (verdict === 'not-sent') await notSent(item);
      log(`"Was it sent?" a day old: ${verdict}`, {session: item.id, hours, stage, after: item.background.afterPress || '', mailReadAfterPress: mail > pressedAt, mailReadHoursAfter: mail > pressedAt ? Math.round((mail - pressedAt) / 3_600_000) : 0});
      out.push({id: item.id, verdict});
    } catch (error) { log('"Was it sent?" a day old: not settled', {session: item.id, verdict, error: error.message}); }
  }
  return out;
}

/** Starts the passes: a minute after the start and after every run that ended well (a Gmail check among them), one at a time. `deps`: {pipeline, storage, terminals, background(), leaveOut, report, log, after}. */
export function startUnknownSettle({pipeline, storage, terminals, background, leaveOut, report, log, after = (run, ms) => setTimeout(run, ms).unref?.()}) {
  let going = null;
  const end = async (item, status) => {
    const result = status === 'applied' ? await pipeline.setStatus(storage, item.url, 'applied') : await pipeline.unapply(storage, item.url);
    if (!result?.ok) throw new Error(result?.error || 'the job could not be saved');
    terminals.setOutcome(item.id, status === 'applied' ? 'submitted' : 'not submitted');
    if (status !== 'applied') { await background().notSent(item.url); leaveOut(storage, item.url); }   // after the stage, as the person's own answer (lib/session-handlers.js)
    terminals.remove(item.id);
  };
  const pass = () => (going ||= settleOldUnknowns({
    list: () => terminals.list(), mailOkAt: () => Date.parse(storage.settings().lastMailOkAt || '') || 0, report, log: (text, fields) => log('apply', text, fields),
    stages: async () => new Map((await pipeline.jobs(storage, 5000)).jobs.map(job => [job.url, job.stage || ''])),
    sent: item => end(item, 'applied'), notSent: item => end(item, 'not-sent'),
  }).finally(() => { going = null; }));
  after(pass, START_MS);
  pipeline?.onRunEnd?.(({code}) => { if (code === 0) pass(); });   // ?.: a test that registers the handlers alone has no pipeline
  return pass;
}
