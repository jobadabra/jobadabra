// When lib/store/carry.js runs for a moved account: at start, after a sleep, within a minute of a change here, and every ten minutes to read in what another computer changed.
// Invariants: nothing is asked for an account that has not moved, or while a move is on; one run at a time; after a run that failed, a change waits for the ten minutes instead of asking every minute.
// Guard: test/unit/main/account-carry.test.js.
import {log as appLog} from './log.js';
import * as pause from './moving-pause.js';
import {carryPrepare} from './store/carry-prepare.js';
import {carry as carryAll, changedHere} from './store/carry.js';
import {signedIn} from './store/device.js';
import * as engine from './store/engine.js';
import {cacheFolder} from './store/server.js';

const TICK_MS = 60_000, FULL_MS = 10 * 60_000, SLEPT_MS = 3 * TICK_MS;

let running = null;   // the one carry under way, the tick's or readIn's: two never touch one cache folder

/** Reads the account in now, not at the next look: a computer that has just taken it (lib/adopt-moved.js) must not show an empty list for a minute.
 * A look already under way is waited for first. -> carry()'s answer; throws what it throws. */
export async function readIn(storage, {carry = carryAll} = {}) {
  while (running) await running.catch(() => {});
  running = carry(storage, {call: engine.call, cache: cacheFolder(storage, signedIn(storage).account), moving: pause.moving});
  try { return await running; } finally { running = null; }
}

/** Starts the looks (every minute; the first at once). Only a moved, signed-in account is asked anything, and never during a move. -> {tick}. */
export function startAccountCarry({storage, every = setInterval, now = Date.now, call = engine.call, moving = pause.moving, carry = carryAll, changed = changedHere, log = appLog}) {
  let ticked = null, full = 0, failed = false;
  async function tick() {
    const at = now(), woke = ticked !== null && at - ticked > SLEPT_MS;
    ticked = at;
    if (running || storage.settings?.().store !== 'server' || moving() || !signedIn(storage).token) return;
    try {
      const cache = cacheFolder(storage, signedIn(storage).account);
      if (!woke && full && at - full < FULL_MS && (failed || !changed(storage, cache))) return;
      full = at;
      running = carry(storage, {call, cache, moving, prepare: carryPrepare});
      const done = await running.finally(() => { running = null; });
      failed = done.failed.length > 0;
      if (failed) log('store', 'not all carried to the account', {failed: done.failed.length, up: done.up.length, down: done.down.length});   // counts only: a file's name can hold a company's
    } catch (error) { failed = true; log('store', 'carrying to the account stopped', {error: String(error?.code || error?.name || 'error')}); }
  }
  every(tick, TICK_MS)?.unref?.();
  tick();
  return {tick};
}
