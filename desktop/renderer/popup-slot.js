// The one slot for connection pop-ups (owner, 2 Nov 2026: "I don't want to overwhelm the user"; spec docs/superpowers/specs/2026-11-02-notify-moments-design.md): Gmail (pages/gmail-offer.js), Always on
// (pages/hosted-moment.js) and the notification pop-ups offer themselves here; at most ONE opens a day, the day shared with the feature hints (lib/feature-hints.js; owner, 13 Dec 2026: one unasked thing a day, an app left open for days included). Guard: test/unit/renderer/popup-slot.test.js.
// One exception, `follow`: the continuation of a press the person just made (Always on's settings, pages/always-on-confirm.js) is not a pop-up out of nowhere, so it also comes after the slot was used; it still never opens over another.
// `urgent`: an application that waits for the person, or a sign-in code a form waits for, is not held back by the day.
// Invariant: a pop-up's "shown once" is written inside its own open(), so one that loses (or does not show) comes back at a later app open, never lost.

export const FOLLOW_MS = 1500;   // Why (13 Dec 2026): how often a follow-up looks again while another dialog is open: soon after the person closes it
export const WINDOW_MS = 5000;   // Why (2 Nov 2026): the moments are noticed within seconds of each other at start (the window asks 3 s after load); wait for all of them, then the highest rank wins

/**
 * -> {offer({id, rank, open}), follow({open})}. `follow` tries at once and again every `followMs` until `open()` shows its dialog; the slot is taken from the first try, so nothing else opens beside it. `open()` resolves true when it showed its dialog. After a collection window the offers are tried from the highest rank down until one shows; from then on
 * `offer` returns false (no second pop-up this run), or with a `day` {free(): boolean or null when it cannot say, take()} the next ones wait for another day. A tie in rank goes to the one offered first. Everything else is injectable for tests.
 */
export function createPopupSlot({setTimer = (fn, ms) => setTimeout(fn, ms), windowMs = WINDOW_MS, followMs = FOLLOW_MS, day = null} = {}) {
  let candidates = [], armed = false, used = false;
  function take() { used = true; void Promise.resolve(day?.take()).catch(() => {}); }
  async function decide() {
    armed = false;
    const free = (await Promise.resolve(day?.free()).catch(() => null)) ?? !used;
    if (!free) candidates = candidates.filter(candidate => candidate.urgent);
    const order = candidates.map((candidate, index) => ({...candidate, index})).sort((a, b) => b.rank - a.rank || a.index - b.index);
    candidates = [];
    for (const candidate of order) {
      let shown = false;
      try { shown = await candidate.open(); } catch { shown = false; }
      if (shown) { take(); return; }
    }
  }
  async function follow(next) {
    if (!next.again) take();
    const shown = await Promise.resolve().then(next.open).catch(() => true);   // a failed one is over: it comes back at the next start
    if (!shown) setTimer(() => follow({...next, again: true}), followMs);
  }
  return {
    follow,
    offer({id, rank, open, urgent = false}) {
      if (used && !day && !urgent) return false;
      candidates = candidates.filter(candidate => candidate.id !== id);
      candidates.push({id, rank, open, urgent});
      if (!armed) { armed = true; setTimer(decide, windowMs); }
      return true;
    },
  };
}

/** The app's slot: every pop-up page offers itself to this one. */
const ask = what => globalThis.window?.pilot?.discovery?.({ask: what});
export const slot = createPopupSlot({day: {free: () => ask('free'), take: () => ask('take')}});
