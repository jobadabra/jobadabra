// LinkedIn jobs on every Find jobs, PR 2/3 (spec docs/superpowers/specs/2026-10-31-linkedin-headless-design.md): the engine's search and the LinkedIn step run side by side
// on the press's ONE clock (lib/search-steps.js). Design: the step never changes or delays the engine's result; Stop, a failing search or the press's deadline ends it; its verdict is
// recorded once (lib/linkedin-session.js noteRun); the jobs it found are scored by the existing light run (visitsArgs) only when the press has time left.
// The job boards that refuse plain reading are read beside it the same way, in their own headless Chrome (lib/headless-boards.js; owner, 12 Nov 2026: "Yes, as boards (Recommended)").
// The steps are registered once by the visits handlers (they need visits.js, which imports pipeline.js: registering here keeps the imports one-way).
// Guards: test/unit/main/search-beside.test.js, test/guards/safety/headless-boards-gate.test.js.
import {noteRun, scheduledReadAllowed, takeScheduledRead} from './linkedin-session.js';

let registered = null, registeredScore = null, registeredBoards = null, registeredTell = null;
/** Register the LinkedIn step: (signal, onLine) -> Promise<{state, jobs, fits?, ...}>, and the light scoring (fits, onLine). null removes them (tests, tools). */
export const setLinkedinStep = (fn, score = null) => { registered = fn; registeredScore = score; };
/** Register what raises the LinkedIn sign-in notice from a verdict's event (lib/linkedin-notice.js linkedinTell). null removes it (tests, tools, demo). */
export const setLinkedinTell = fn => { registeredTell = fn; };
/** Register the job boards' step: (signal, onLine) -> Promise<{state, jobs, fits?}>. null removes it (tests, tools). */
export const setBoardsStep = fn => { registeredBoards = fn; };

/**
 * True for a person's own Find jobs press (the button, Telegram's run, a resumed press, the first press): the runs that read LinkedIn and the job boards.
 * Why (31 Oct 2026, Gitar on #2699): a re-score and "Search wider" also pass through the search task and never read them. The timer's own run reads LinkedIn jobs only, at most
 * twice a day (scheduledRun below; owner, 15 Dec 2026: "Yes, at most twice a day", ending the 26 Oct "not started automatically in the background" for this read).
 */
export const ownPress = ({mode, trigger, employers = false, note = ''}) => mode === 'run' && ['you', 'first'].includes(trigger) && !employers && !note;

/** A scheduled Find jobs on this Mac (the timer's own run, nothing narrower): it may read LinkedIn jobs, at most twice a day (lib/linkedin-session.js takeScheduledRead). */
export const scheduledRun = ({mode, trigger, employers = false, note = ''}) => mode === 'run' && trigger === 'schedule' && !employers && !note;

/**
 * The search task's one call: the LinkedIn and job boards steps beside `steps` for a person's own press (ownPress); the LinkedIn step alone beside a scheduled run that still has a
 * LinkedIn turn today (owner, 15 Dec 2026: "Yes, at most twice a day"; the boards stay a person's press only); `steps` alone for every other run. -> steps' result.
 */
export const besideSteps = (storage, onLine, signal, press, steps, {turn = takeScheduledRead} = {}) => (ownPress(press) ? withBeside(storage, onLine, signal, steps)
  : scheduledRun(press) && registered && turn(storage) ? withBeside(storage, onLine, signal, steps, {boards: null}) : steps());

/**
 * The scheduled LinkedIn read alone, for a Mac whose search our servers run (owner, 15 Dec 2026: a scheduled Find jobs reads it, at most twice a day).
 * -> (onLine, signal, opened) => Promise, or null when none may start now. The turn is counted, and `opened` called, only when LinkedIn is really opened,
 * so a read that never got there costs nothing. No engine search and no job boards.
 */
export function linkedinTurn(storage, {allowed = scheduledReadAllowed, turn = takeScheduledRead, ...options} = {}) {
  if (!registered || !allowed(storage)) return null;
  return (onLine, signal, opened = () => {}) => withBeside(storage, onLine, signal, async () => true,
    {...options, boards: null, opening: () => { if (!turn(storage)) return false; opened(); return true; }});
}

const SCORE_NEEDS_MS = 40000;   // under this much of the press left, the jobs wait for the next search (an engine step needs a few seconds to start)
/**
 * Run `main` (the engine's steps) with the LinkedIn step and the job boards step beside it, each in its own browser, on one deadline. -> main's result, whatever the steps do.
 * signal: Stop. deadlineMs: when the steps must end (the press's end, less a margin, so the session has left the browser before the press does).
 * Each step is called (signal, onLine, ended): `ended` aborts when the engine's steps ended (or failed), so a step that waits for the engine's news
 * (the boards step: boards refused during this press) stops waiting then, not at the deadline; it is not Stop, what a step began it may finish.
 */
export async function withBeside(storage, onLine, signal, main, {step = registered, boards = registeredBoards, score = registeredScore, tell = registeredTell, opening, deadlineMs = 170000, budgetMs = 180000, now = Date.now, record = noteRun} = {}) {
  if (!step && !boards) return main();
  const startedAt = now(), own = new AbortController(), stop = () => own.abort();
  if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, {once: true});
  const timer = setTimeout(stop, deadlineMs), ended = new AbortController();
  const beside = fn => (fn ? Promise.resolve().then(() => fn(own.signal, onLine, ended.signal, opening)).catch(() => null) : Promise.resolve(null));
  const aside = Promise.all([beside(step), beside(boards)]);
  let outcome;
  try { outcome = await main(); } catch (error) { stop(); ended.abort(); await aside; clearTimeout(timer); signal?.removeEventListener('abort', stop); throw error; }   // Stop stays wired until the steps end: it can come after the engine's steps
  ended.abort();
  const [result, read] = await aside;
  clearTimeout(timer);
  signal?.removeEventListener('abort', stop);
  if (result && result.state !== 'off') {
    const noted = record(storage, {...result, at: new Date(now()).toISOString()});
    try { tell?.(noted); } catch { /* a notice that cannot be shown never changes the search */ }   // #3911
  }
  const fits = (result?.fits || 0) + (read?.fits || 0);   // one light scoring run for the jobs both steps added
  if (fits && score && !own.signal.aborted && now() - startedAt < budgetMs - SCORE_NEEDS_MS) await score(fits, onLine).catch(() => {});
  return outcome;
}
