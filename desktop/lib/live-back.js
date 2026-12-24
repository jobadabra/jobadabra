// Brings a dropped live view back by itself: the connection to the hidden browser's page closes when the computer goes to sleep, while the page and the person's open view are still there.
// Why (A288, owner live on 0.9.107, 23 Dec 2026): the lid was closed, the picture ended within 45 ms of it, and the drawer said "The page is hidden" until Watch live was pressed.
// Invariants: only a view that was showing comes back, and only while its window still has it open (`current`); a few tries, never for ever; nothing is tried while the computer sleeps, and that wait has an end too;
// a page that is gone is told at once. Used by live-view-handlers.js. Guard: test/unit/main/live-back.test.js.
import {awakeNow, awakeSinceWake} from './awake.js';

export const PAUSES = [0, 500, 1500, 4000];   // before each try
const LOOK_MS = 1000, LOOKS = 120;   // while asleep: timers stand still in a real sleep, so this counts only time the app runs (dark wakes). Past it, it tries anyway
const STEADY_MS = 30_000;   // a view that stood this long starts with all its tries again; one that drops sooner uses up what is left

/** `asleep()`, `pause(ms)`, `clock()` (time awake): the computer's own, given by tests. -> comeBack(session, {current, open}). */
export function createComeBack({asleep = () => awakeSinceWake() === 0, pause = ms => new Promise(done => { setTimeout(done, ms).unref?.(); }), clock = () => awakeNow(), log = () => {}} = {}) {
  const spent = new Map();   // session -> {tries, at}: the tries used since it last stood steadily
  async function untilAwake(current) {
    for (let looks = 0; looks < LOOKS && asleep() && current(); looks++) await pause(LOOK_MS);
  }
  /**
   * `current()`: whether the view is still wanted; `open()` -> liveOpen's answer ({ok, closed?}). -> 'back', 'gone' (the page is closed), 'failed' (every try used) or 'over' (hidden, or opened anew meanwhile).
   */
  return async function comeBack(session, {current, open}) {
    const before = spent.get(session), from = clock();
    // A sleep explains its drop and uses up nothing: a closed computer wakes for seconds many times a night, and the picture has to be there in the morning.
    let tries = before && !asleep() && from - before.at < STEADY_MS ? before.tries : 0, end = 'failed';
    while (tries < PAUSES.length) {
      if (PAUSES[tries]) await pause(PAUSES[tries]);
      await untilAwake(current);
      if (!current()) { end = 'over'; break; }
      tries += 1;
      const answer = await Promise.resolve().then(open).catch(() => null);
      if (!current()) { end = 'over'; break; }
      if (answer?.ok) { end = 'back'; break; }
      if (answer?.closed) { end = 'gone'; break; }
    }
    if (end === 'back') spent.set(session, {tries, at: clock()}); else spent.delete(session);
    log('apply', 'live view: after the connection closed', {session: session.slice(0, 16), end, tries, awakeMs: Math.round(clock() - from)});
    return end;
  };
}
