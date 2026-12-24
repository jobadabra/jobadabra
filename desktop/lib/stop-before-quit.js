// "Stop all and quit", and the system box's "Stop and quit": every live application is stopped for good before the app closes, so nothing of it continues at the next start (lib/background-continue.js).
// Why (owner, 19 Dec 2026, "Yes, always continue (Recommended)" and, on the pop-up's picture, "Yes, ship it (Recommended)"): a plain quit continues next time, so the choice that ends them must be recorded as the person's Stop.
// Guard: test/guards/safety/quit-continues.test.js.
import {backgroundApplyFor} from './background-apply-controller.js';
import * as server from './server.js';
import {stopFrom} from './stop-all.js';
import * as terminals from './terminals.js';

const WRITE_MS = 5000;   // the most a quit waits for the store: the mark itself is saved with the session list as the app closes (terminals.js shutdown), and the next start reads it as a Stop too

/** Stops every live application of this app: marked at once, every browser asked, then handed over in the store. -> how many were marked. Never rejects. */
export async function stopBeforeQuit(storage, {list = terminals, ask = server.requestStop, background = () => backgroundApplyFor(storage), ms = WRITE_MS, log = () => {}} = {}) {
  const {marked} = stopFrom(list, {source: 'user'});
  let timer;
  try {
    ask();
    await Promise.race([background().stopMany(marked), new Promise(resolve => { timer = setTimeout(resolve, ms); })]);
  } catch (error) { log('apply', 'stopped before the quit, not yet in the store', {error: String(error?.message || error)}); }
  clearTimeout(timer);
  log('apply', 'every application stopped before the quit', {marked: marked.length});
  return marked.length;
}

/** Which of these sessions still have their page open in the hidden browser: a Set of ids, empty when that browser does not run; rejects when it does not answer (lib/quit-on-page.js openOnes). */
export const openPagesOf = async (storage, ids, {background = () => backgroundApplyFor(storage)} = {}) => background().heldParts.browser().sessionsWithPage(ids);
