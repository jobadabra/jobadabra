// After a restart, a form whose Submit has no known result stays closed: it is not filled again until it is known that it was not sent (A128). One the site itself refused is known, so it comes back filled (A85). Nothing here ever presses Submit.
// Why (owner, 22 Dec 2026, after two such forms came back filled on 0.9.87 with "Form filled: a few things left for you" beside "Was it sent?"): "Let's make sure that we collect enough data/logs/evidences so that we can answer this
// question programtically, withouth relying on user". Until then a filled copy is one click on the site's own Submit away from a second application. Narrows "Reload with same answers (Recommended)" (owner, 21 Dec 2026, A85) to the refused ones.
// A version before this one filled it again: such a run carries `unsurePress`, and every end of it is "check whether it went through" again.
import {reopenedNow} from './background-continue.js';

const UNKNOWN = 'submission_outcome_unknown';   // words-ok: our own hand-off reason id, not page knowledge
const REFILLING = new Set(['queued', 'preflight', 'filling']);
const REFUSED = new Set(['refused', 'spam', 'unsent']);   // known not to be sent (lib/after-send.js): the site did not take it, or nothing left the page
const MODES = new Set(['fill', 'auto']), TRIES = 2;   // as background-continue.js: a page that will not stay open is the person's after two reopenings in ten minutes

export const ON_ITS_PAGE =new Set(['captcha_runtime', 'bot_check_unknown']);   // words-ok: our own hand-off reason ids, not page knowledge
/**
 * Pure: a run that was sent and that its site then stopped with a check of its own (a robot check, a code it e-mailed), held for the person on that page. With the page gone nobody can finish it there and nothing says whether it
 * arrived, so it is asked "Was it sent?" as any press with no known result; while the page is open there is nothing to ask. A form our servers hold has its page there, not here.
 * Why (A288, 24 Dec 2026): the hidden browser ends with the app, so after an update such a run said "Continue", and that press was refused with "The same form is open for you". Nothing led on from there.
 * `state`: the job's saved run, or null. -> true or false; reads only its argument.
 */
export const sentAtCheck = state => !!state?.manualOverride && ON_ITS_PAGE.has(state.reason) && !state.receiptAt && !state.cloudAt && !!(state.attempt || state.submittedAt || state.humanSubmittedAt);

const handedOver = state => state.state === 'needs_user_handoff' && state.reason === UNKNOWN;   // words-ok: our own state id
const refilling = state => !!state.unsurePress && REFILLING.has(state.state);
// A press that was not sent. The person's "It was not sent" and a press on our servers are not this.
const refused = (state, now) => REFUSED.has(state.afterPress) && MODES.has(state.mode) && !state.cloudAt && !state.notSentAt && !state.receiptAt && reopenedNow(state, now).length <= TRIES;

/**
 * Pure: what a restart at `now` does with a run whose Submit has no known result; null for any other run. `mayRefill`: its form was kept, nobody stopped it and the job can still be applied to.
 * {does: 'refill', state}: fill it again in Background. An earlier resume is over: the extension refuses `resumed` over a pressed row.
 * {does: 'ask'}: an earlier version was filling it again when the app closed: back to "check whether it went through".
 *   So is one its site stopped with a check after the Send: that page ended with the app (sentAtCheck).
 * {does: 'stay'}: it stays closed; with `state`, that is saved. `unsurePress` there: its press was counted already (lib/press-line.js). The word "form" is kept: what the app itself read after the press is its evidence,
 *   so the job goes on saying "the form is still open", not "Was it sent?" (A159, owner, 22 Dec 2026, through 27: "next time we should have our own/app evidences (logs...)"; Amboss lost its word at an update).
 */
export function unsureRestart(state, {now, mayRefill}) {
  if (sentAtCheck(state)) return {does: 'ask'};
  if (!handedOver(state) && !refilling(state)) return null;
  if (mayRefill && refused(state, now)) return {does: 'refill', state: {...state, unsurePress: true, resumedAt: 0, reopens: reopenedNow(state, now)}};
  if (refilling(state)) return {does: 'ask'};
  return {does: 'stay', state: state.afterPress === 'form' && !state.unsurePress ? {...state, unsurePress: true} : null};
}

/** Carries out what unsureRestart decided, with the store's own writes. -> the saved run, or null when it stays closed. */
export async function settleUnsure({does, state}, {refill, ask, keep}) {
  if (does === 'refill') return refill(state);
  if (does === 'ask') return ask();
  if (state) await keep(state);
  return null;
}

/** The reason a hand-over is saved with: a run filled again after an unknown press stays "check whether it went through", whatever ends it. */
export const handoffReason = (state, reason) => (state.unsurePress ? UNKNOWN : reason);
