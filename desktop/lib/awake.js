// The time this computer has been awake: Date.now() minus the time it slept. Watchdogs measure with it, so a Mac asleep with its lid
// closed is not a run gone quiet (7 Oct 2026: a scheduled refresh was stopped twice for "no output for 15 min", each time the moment the
// Mac woke up). Fed by Electron's powerMonitor (suspend / resume); without it (tests, a CLI) it is Date.now().
let slept = 0, suspendedAt = null, wokeAt = null;

// Why (20 Dec 2026, owner): a brief nighttime wake can end before the network settles.
export const WAKE_SETTLE_MS = 60_000;

export function watchSleep(powerMonitor, log = () => {}, now = () => Date.now()) {
  // Told when it starts too: a dark wake (Power Nap) runs the app's work while macOS still says asleep, and the one line at the real wake came hours later (21 Dec 2026: 00:51 to 03:18).
  powerMonitor?.on('suspend', () => { suspendedAt = now(); log('run', 'the computer is going to sleep: work in a dark wake may break on the network'); });
  heartbeatLog = log;
  powerMonitor?.on('resume', () => {
    if (suspendedAt == null) return;
    const at = now(), ms = Math.max(0, at - suspendedAt);
    slept += ms;
    suspendedAt = null;
    if (ms > 0) wokeAt = at;
    log('run', 'the computer slept: watchdogs do not count it', {slept_s: Math.round(ms / 1000)});
  });
}

// Electron does not always send suspend/resume (JOB-PILOTTO-APP-14: a run stopped for "no output for 530 min" after a night asleep). Timers freeze
// while asleep, so a gap between two ticks of this heartbeat, beyond what suspend/resume already reported, is sleep too.
const TICK_MS = 5000, GAP_MS = 30000;
let lastTick = null, sleptAtTick = 0, beat = null, heartbeatLog = () => {};
export function noteTick(now = Date.now()) {
  if (lastTick != null && now - lastTick > GAP_MS) {
    const missed = now - lastTick - TICK_MS - (sleptMs(now) - sleptAtTick);
    if (missed > 0) { slept += missed; wokeAt = now; heartbeatLog('run', 'the computer slept (no suspend event): watchdogs do not count it', {slept_s: Math.round(missed / 1000)}); }
  }
  lastTick = now;
  sleptAtTick = sleptMs(now);
}
export function startHeartbeat() {
  if (beat) return;
  noteTick();
  beat = setInterval(() => noteTick(), TICK_MS);
  beat.unref?.();
}

// Milliseconds the computer has slept since the app started (while asleep, the sleep so far).
export const sleptMs = (now = Date.now()) => slept + (suspendedAt == null ? 0 : Math.max(0, now - suspendedAt));
// Why (31 Dec 2026): after a sleep every overdue timer fires at once, and a watchdog's can fire before the heartbeat's. It counts the gap itself, or it takes the sleep for silence.
export const awakeNow = (now = Date.now()) => {
  if (lastTick != null && now - lastTick > GAP_MS) noteTick(now);
  return now - sleptMs(now);
};
/** Milliseconds awake since the latest observed sleep. Zero during a suspend, Infinity before any wake. */
export const awakeSinceWake = (now = Date.now()) => suspendedAt != null ? 0 : wokeAt == null ? Infinity : Math.max(0, now - wokeAt);
/** Whether something that began when sleptMs() was `sleptBefore` crossed a sleep, or ends while the computer is still waking (WAKE_SETTLE_MS): its failure may be the sleep's, not ours. */
export const crossedSleep = (sleptBefore, now = Date.now()) => sleptMs(now) > sleptBefore || awakeSinceWake(now) < WAKE_SETTLE_MS;
/** Whether the computer is asleep or still waking now (WAKE_SETTLE_MS): what fails now may be the sleep's, not ours. */
export const aroundWake = (now = Date.now()) => awakeSinceWake(now) < WAKE_SETTLE_MS;
/** Resolves once the computer is awake and its wake has settled (at once when no sleep was seen), or as soon as `stop()` says so. A dark wake is still a sleep: the network lasts seconds there. */
export async function awakeAgain(stop = () => false, wait = ms => new Promise(done => setTimeout(done, ms))) {
  while (!stop() && awakeSinceWake() < WAKE_SETTLE_MS) await wait(TICK_MS);
}
/** Clears all observed sleep and wake times between tests. */
export function resetSleepForTests() { slept = 0; suspendedAt = null; wokeAt = null; lastTick = null; sleptAtTick = 0; heartbeatLog = () => {}; }
