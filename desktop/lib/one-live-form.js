// One application is live in one place: before the person's Chrome opens a form the hidden browser holds, that run is handed over and its answers go along. Never two forms of one job that can both be sent.
import {sameJob} from '../renderer/same-job.js';
import {pressedUnsure} from '../renderer/ready-groups.js';
import {UNREADABLE_WORDS} from './run-unreadable.js';
import {answersFromSnapshot, keepForJob} from './ready-handoff.js';

// Why (13 Dec 2026, owner's run): Submit was pressed and no confirmation came. A fill, Start again, Open in my browser or
// (21 Dec 2026, A34) Apply in Chrome is the way to send the same application twice, so only the person's answer moves it: one refusal for the session's buttons and for moveOut.
export const UNSURE = {ok: false, error: 'Submit was already pressed for this application. Check whether it went through, and do not send it again until you know.'};
/** The refusal of every button that would take a form away while its Submit is out: the site's reply settles it. */
export const beingSentNow = company => ({ok: false, error: `${company || 'This application'} is being sent right now. Its reply from the site settles it; wait a moment.`});

/**
 * Moves the hidden browser's session `old` out of it, for the person's Chrome: the store's hand-over first (it refuses a form being sent), then the page's answers are kept for the job's addresses.
 * `background` the controller, `read` reads the held page (live-view-handlers.js readHandoff), `served(id)` the hand-off of a form our server filled. -> {ok: true} or {ok: false, error}; refused, nothing was closed or opened.
 */
export async function moveOut(old, {background, read, keep = keepForJob, served = async () => null}) {
  if (pressedUnsure(old.background)) return UNSURE;
  const handed = await background.handOver(old.id, read);
  if (handed?.why === 'sending') return beingSentNow(old.company);
  if (handed?.why === 'unsure') return UNSURE;
  if (handed?.why === 'unreadable') return {ok: false, error: UNREADABLE_WORDS};
  if (!handed?.ok) return {ok: false, error: 'This application\'s hidden form could not be handed over. Try again.'};
  const kept = handed.handoff || await served(old.id);   // a form our server filled has no hidden tab here: its hand-off is there
  // A local hand-over carries no answers of its own (only our server's runs do): the page's own filled fields become them, typed back with no AI (ready-handoff.js answersFromSnapshot).
  // No page kind: the hidden browser may have stopped on a posting or a sign-in page, so the person's Chrome reads its kind as usual (Claude review on #4819).
  if (kept) keep(kept.night ? kept : {...kept, night: {role: '', answers: answersFromSnapshot(kept.snapshot?.fields)}}, old.url);
  return {ok: true};
}

/** The default `move` of a caller that hands none in: it refuses, so Chrome never opens beside a live hidden form (the app's handlers hand in one-live-form-wiring.js chromeWay). */
export const refuseMove = async () => ({ok: false, error: 'This application\'s hidden form could not be handed over. Try again.'});

/**
 * Before Chrome opens `url`: an ended hidden run leaves the list (`release`), a live one is moved out (`move(old)` -> moveOut's answer) and its session goes, so the Chrome form is a session of its own.
 * Why (A34, 21 Dec 2026): Apply in Chrome on a job the hidden browser was filling opened a tab into the same session and left that run its Submit permit: two forms, both could be sent.
 * One already handed to the person keeps its session (a bot check, a question). -> null (Chrome may open), or the refusal.
 */
export async function clearForChrome(url, {term, release, move}) {
  await release(url).catch(() => false);
  const old = term.list().find(item => item.background && !item.outcome && item.kind === 'form' && sameJob(item.url, url));
  if (!old || (old.background.manualOverride && !pressedUnsure(old.background))) return null;
  const moved = await move(old).catch(error => ({ok: false, error: String(error?.message || error)}));
  if (!moved.ok) return moved;
  term.remove(old.id);
  return null;
}
