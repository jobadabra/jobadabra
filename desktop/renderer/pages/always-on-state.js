// The one read of Always on's state for the window: whoever changes it (a turn on or off, the address saved in Notifications, hours taken by our servers) asks for it, and every part that shows it draws
// on one event: the card (pages/hosted.js), the choice, Run mode and Schedules (pages/connections.js).
// Why (13 Dec 2026, seen in the staging app): the card read the address only at start, so a person who added it came back to "Add your e-mail", and Run mode never heard of our servers.
// Invariants: an answer that lands after a newer question changes nothing. Guard: test/unit/renderer/always-on-state.test.js.
import {shared} from './shared.js';

/** Sent on `window` after each read: shared.hosted (the app's and the site's record) and shared.hostedMail (notifyState's answer, or null) are new. */
export const READ = 'always-on-read';
const CHANGES = ['hosted-changed', 'notify-changed', 'always-on-turned-on'];

let latest = null;
/** Asks the app again. Resolves when the newest question is answered and told, also for a caller whose own question was overtaken. */
export function readAlwaysOn() {
  const mine = (async () => {
    const [hosted, mail] = await Promise.all([window.pilot.hostedState(), window.pilot.notifyState().catch(() => null)]);
    if (latest !== mine) return latest;
    shared.hosted = hosted; shared.hostedMail = mail;
    window.dispatchEvent(new Event(READ));
  })();
  latest = mine;
  return mine;
}

/** Starts listening: every change named above, and main's own word (matches arrived, our servers took new hours), reads the state again. Once, at the window's start. */
export function followAlwaysOn() {
  const again = () => { readAlwaysOn().catch(() => {}); };   // no answer: the parts stay as they are
  for (const name of CHANGES) window.addEventListener(name, again);
  window.pilot.onHostedArrived(again);
}
