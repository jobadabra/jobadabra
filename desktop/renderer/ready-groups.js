// Applying → Ready to send: which jobs stand in which of its groups, from the job's ONE stored check and the forms the hidden browser holds. Pure, no window, no I/O.
// The verdict is modeOfRead (apply-triage-mode.js), the same one the Jobs chip, the Full automation split and the schedule (lib/scheduled-apply.js) read; nothing is judged here.
// Guard: test/unit/renderer/ready-groups.test.js.
import {awaitsMatch, modeOfRead} from './apply-triage-mode.js';
import {leftForPerson} from './left-for-person.js';
import {startable} from './open-to-apply.js';

/** unsure: Submit was pressed and no confirmation came back. submit: filled, only Submit is left. auto: the check found nothing for the person to do. needs: the person has to answer, sign in or pass a check first. waiting: only the app's own comparison with the saved answers is left, so it asks for nothing (13 Dec 2026). */
export const READY_GROUPS = Object.freeze(['unsure', 'submit', 'auto', 'needs', 'waiting']);

const HANDED = new Set(['needs_user_handoff', 'manual_submit_required']);   // a filled form the hidden browser gave back: a missing answer, a captcha, a stop

// A form our server filled completely (lib/cloud-runs.js FILLED): handed back with only Submit left. One that stopped there at a question or a robot check has another reason and needs the person.
const filledAway = held => HANDED.has(held.state) && held.reason === 'filled_on_server';

/**
 * Whether Submit was pressed on an application and no confirmation came back (a session's `background`): the person checks whether it went through. Never sent, and never a form to fill or send.
 * Why (13 Dec 2026, the end-to-end run): three of them stood under "Needs you first" as "its filled form waits for you", which asks for the same application twice.
 */
export const pressedUnsure = held => held?.state !== 'receipt_confirmed' && (!!held?.unsurePress || HANDED.has(held?.state) && held.reason === 'submission_outcome_unknown');   // unsurePress: the form is being filled again after it (lib/unsure-restore.js)
const CHROME_ASK_MS = 60_000;   // the site's confirmation page is seen within seconds; a minute without one is asked about
/** The person's Send in their own Chrome that nothing confirmed, as the stored run a hidden form has for it, so one card, one row step and one wording serve both; null while there is nothing to ask. Pure. */
export const chromeSend = (item, now = Date.now()) => (!item?.background && item?.sentAt && !item.outcome && now - item.sentAt >= CHROME_ASK_MS ? {mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: item.sentAt} : null);
/** The run a screen reads for `item`: its hidden form's, or the Send in the person's own Chrome that is still asked about. */
export const runOf = item => item?.background || chromeSend(item);
/** How long until `chromeSend` asks, ms; 0 when it asks already or nothing was sent. */
export const chromeAskIn = (item, now = Date.now()) => (!item?.background && item?.sentAt && !item.outcome ? Math.max(0, item.sentAt + CHROME_ASK_MS - now) : 0);

const AFTER_WORDS = new Set(['form', 'unsent', 'moved', 'refused', 'spam', 'check_failed']);
/**
 * What the page was after the press that came with no confirmation (A63/A65, owner via coordinator 27, 21 Dec 2026): 'form' = the form is still there (shown with what it still asks), 'moved' = the page
 * went on and the AI read neither an error nor a form (Sent, "not confirmed yet"), '' = not known (a quit, no reply, an older record, an unclear read): the person is asked.
 */
export const afterPressOf = held => (pressedUnsure(held) && AFTER_WORDS.has(held.afterPress) ? held.afterPress : '');
/** The page moved on after Send with no error and no form: its job is in Sent as "Not confirmed yet" (never counted as confirmed). */
/** The site said it did not accept the application (A88): 'refused', or 'spam' when it said spam. */
export const pressedRefused = held => ['refused', 'spam', 'check_failed'].includes(afterPressOf(held));
export const pressedMoved = held => afterPressOf(held) === 'moved';
/** The form is still open after Send: the person is shown what it still asks. */
export const pressedForm = held => ['form', 'unsent'].includes(afterPressOf(held));
/**
 * The headline of a Send with no confirmation, one source for the drawer (live-card.js) and the page's own panel (lib/review.js, A154): refused, the form still asks, the page moved on, or "Was it sent?".
 * Why (owner, 22 Dec 2026, via coordinator 27, "Yes, ship it (Recommended)": "Send pressed + page moved on → Sent, 'Not confirmed yet'"): a moved page reads as its Sent row does, never "Was it sent?".
 */
export const sendTitleKey = held => (pressedRefused(held) ? 'pagesApplying.refusedTitle' : pressedForm(held) ? 'pagesApplying.formStillTitle' : afterPressOf(held) === 'moved' ? 'pagesApplying.notConfirmedYet' : 'pagesApplying.wasItSent');

/** The hand-overs that end a Ready form's run for good (a subset of lib/background-apply-store.js FINISHED_REASONS): the person's Stop or Cancel, a mode change, or a posting
 * or form that went away. A closed app or an update restart keeps it in Ready to send: its kept copy reopens (review on #4917). */
const LET_GO = new Set(['stopped', 'cancelled', 'mode_changed', 'no_form', 'posting_gone', 'no_progress', 'ai_stopped', 'not_sent']);   // words-ok: our own hand-off reason ids, not page knowledge
/**
 * Whether a form reached Ready to send in this run (the store's readyToSendAt stamp, lib/background-apply-store.js ready).
 * Ready to send means only Send is left. Why (owner, 21 Dec 2026, live, on a form that stood here with a required question open): "The session is in "Ready to send" but asks for "Answer"... This is a bug.
 * IN ready to send should be only the button "Send"... No further action from the user." So a hand-over that leaves something for the person (left-for-person.js) is Needs you.
 * This replaces the exception of 18 Dec 2026 ("something from 'Ready to send' can move only forward"), which now holds only for what asks nothing on the form: the app's own reopening, a page found closed.
 * Why-changed: a press with no confirmation stayed in Ready to send — A103 (owner's 0.9.85 report): it stood both there and in Needs you, and Ready to send offers Send. An unconfirmed Send is never Ready: its page moved on = Sent
 * "Not confirmed yet" (A63/A65), else Needs you.
 * held: a session's background (null-safe) -> true while its run keeps the stamp and has not ended for good (LET_GO).
 */
export const wasReady = held => Number(held?.readyToSendAt) > 0 && held.state !== 'receipt_confirmed' && !(HANDED.has(held.state) && (LET_GO.has(held.reason) || leftForPerson(held.reason))) && !pressedUnsure(held);
/** A form filled ahead with only Submit left (our server's, or the hidden browser's review): Ready to send's "submit" group, as the reports read it. One that reached Ready and was handed back
 * keeps its real group (needs, unsure) for the reports; the screens place it on Ready to send (readyHeld; Codex review on #4917). */
export const filledAhead = held => !!held && (filledAway(held) || (held.mode === 'fill' && held.state === 'ready_for_review'));
/**
 * -> {unsure: [{session}], submit: [{session}], auto: [{job, read}], needs: [{session} | {job, read}], waiting: [{job, read}]}, best score first; in `needs` the forms already filled come before the jobs only checked.
 * A job with an application going on is only its session; a job never checked, not eligible, not readable or cancelled by the person is in none.
 * `readOf(url)` gives a job's check or null; `sessions` is the Applying list; `allowIneligible` is the saved "Apply to jobs marked not eligible" (apply-settings-model.js applyOf).
 * Why (19 Dec 2026, owner's 0.9.71 retest A04): a job marked not eligible stood under "Needs you first" because its form was readable; a readable form is not eligibility.
 */
export function readyGroups(jobs = [], sessions = [], readOf = () => null, {allowIneligible = false} = {}) {
  const open = sessions.filter(item => !item.outcome), going = new Set(open.map(item => item.url));
  const inState = fits => open.filter(item => item.background && fits(item.background)).map(session => ({session}));
  // The groups say each form's real state (the scheduled report and the daily message read them; Codex review on #4917); only the screens place one from Ready to send there (readyHeld).
  const groups = {unsure: inState(pressedUnsure), submit: inState(held => filledAhead(held) && !pressedUnsure(held)), auto: [], needs: [], waiting: []};
  // Screens only (readyHeld): every other state of a Ready form, reopening included; not enumerable, so the reports' groups keep their shape.
  Object.defineProperty(groups, 'held', {value: inState(held => wasReady(held) && !filledAhead(held))});
  for (const job of jobs) {
    if (job.cancelled) continue;   // the person cancelled its application: it stays on Jobs until they apply again, which ends the mark (lib/scheduled-apply.js appliedAgain; A66, seen live 21 Dec 2026)
    const read = startable(job, {allowIneligible}) && !going.has(job.url) ? readOf(job.url) : null;
    if (!read || read.unreadable === true) continue;
    if (awaitsMatch(read)) { groups.waiting.push({job, read}); continue; }
    const {mode} = modeOfRead(read);
    if (mode === 'auto') { if (!job.notSent) groups.auto.push({job, read}); }   // after "It was not sent" only the person sends it: it waits on Jobs, not under "Can be applied automatically"
    else if (mode !== 'none') groups.needs.push({job, read});
  }
  for (const name of ['auto', 'needs', 'waiting']) groups[name].sort((a, b) => (b.job.fit ?? -1) - (a.job.fit ?? -1));
  groups.needs.unshift(...inState(held => HANDED.has(held.state) && !filledAway(held) && !pressedUnsure(held)));
  return groups;
}
/** Count jobs with a send or start action. The comparison and verification groups have their own totals. */
// Why (owner, 18 Dec 2026, via coordinator 27, "Yes, build it (Recommended)"): Ready to send holds saved, filled forms only; a job the check only read waits on Jobs, not here.
export const readyCount = groups => groups.submit.length + readyHeld(groups).length;
/** The forms that reached Ready to send and are in any other state since (reopening, a question, a check): drawn on Ready to send's own list, their
 * row saying what each waits on (next-step.js readyStep); the reports read the other groups, never this one (Codex review on #4917). -> [{session}] */
export const readyHeld = groups => groups.held || [];

/** Where a report's "Ready to send" click lands now (A194): 'needs' when nothing is left there and a press that may not have gone through waits in Needs you. */
export const reportStage = sessions => (!readyCount(readyGroups([], sessions)) && sessions.some(item => !item.outcome && pressedUnsure(item.background)) ? 'needs' : 'ready');

