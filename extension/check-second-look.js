// A second look before a filled application is handed over for a site's check the form judge named: the page is read afresh and the judge is asked once more, about the check alone.
// Why (24 Dec 2026, seen live, via coordinator 27): a full form whose page held only an invisible check's corner badge was handed over twice as "the site has a check", with nothing on it to solve and Send shut.
// On a form that still has open questions it asks nothing: the page's reader finding no check but an invisible one's badge, the form goes to the person for its questions, not for a check (questionsFirst).
// It only ever runs before a hand-over, never on a form already held, and it presses and types nothing. The form goes on only when the page's own reader finds no check AND the second answer says "none";
// "check", "unsure", no answer or an unreadable page leave the first verdict as it was. The Submit gate still reads the page itself afterwards. Guard: desktop/test/guards/safety/check-second-look.test.js.
import {checkFactsIn} from './background-submit.js';
import {decide} from './log.js';

// Sessions whose second look said "none", and when: a check hand-over soon after is told to the app as such, so a wrong "none" is seen on real installs (desktop/lib/check-resume.js heldAfterNone).
const saidNone = new Map(), SOON_MS = 10 * 60 * 1000;
/** -> {afterNoneMs} when `session` is handed over for a check within 10 minutes of a second look that said none (asked once), else {}; `forCheck` false: another hand-over, which asks nothing. */
export function afterNone(session, now = Date.now(), forCheck = true) {
  if (!forCheck) return {};
  const at = saidNone.get(session);
  saidNone.delete(session);
  return at && now - at < SOON_MS ? {afterNoneMs: now - at} : {};
}

/** Whether this verdict may be looked at again: a robot check named on a run that is still going. */
const mayLook = (context, answer) => !!context && ['fill', 'auto'].includes(context.mode) && !context.manual && !context.attempt && answer?.botCheck === true;

/**
 * -> the verdict to go on with: the second one when both looks find no check, else the first as it came.
 * `context`: the run (backgroundContext); `inPage(func, args, world)`: runs a function in the form's frame; `read()`: the page afresh, {sketch, seal}; `ask(sketch)`: the judge's second answer.
 * @returns {Promise<{answer: object, seal?: string, sketch?: object}>}
 */
export async function secondLook({context, answer, inPage, inspect, read, ask}) {
  if (!mayLook(context, answer)) return {answer};
  const [facts, form] = [await inPage(checkFactsIn), await inspect()];
  const said = (second, more = {}) => decide('apply', 'check: the second look', {session: context.session, judge: 'check', page: !facts ? 'unread' : facts.check ? 'check' : 'none', badge: facts?.badge === true, complete: form?.requiredComplete === true, second, ...more});
  // Why (24 Dec 2026, seen live, via coordinator 27): a form with one required question still empty was held as "A bot check needs you" for a badge only; the drawer named no question and had no Send.
  // The questions come first: the form is handed over as the questions it still has, and once they are answered the page is judged again, where a check that is named gets this second look.
  // Only with the badge proven (e2e apply-7of8 and 8of8, 24 Dec 2026): a check drawn as a plain required tick box is an open field to the reader too, and must stay a check.
  if (facts && !facts.check && facts.badge && form?.requiredComplete === false && facts.open > 0) { said('questions_first', {open: facts.open}); return {answer: {...answer, questionsFirst: true}}; }
  if (!facts || facts.check || form?.requiredComplete !== true) { said('not_asked'); return {answer}; }
  const {sketch, seal} = await read();
  // Told here only (24 Dec 2026, measured): said on the first look too, the badge once talked the judge past a real tick box on the same page; here it is asked about the check alone.
  if (sketch && facts.badge) sketch.cornerBadge = true;
  const next = sketch ? await ask(sketch).catch(() => null) : null;
  const none = !!next?.answer && next.check === 'none' && next.botCheck === false;
  said(next?.check || 'no_answer', {goesOn: none});
  if (none) saidNone.set(context.session, Date.now());
  return none ? {answer: next, seal, sketch} : {answer};
}
