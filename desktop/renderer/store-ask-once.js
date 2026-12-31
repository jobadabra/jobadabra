// The server-store questions on their own, from the running app: right after the person turns Always on on, or at the app's start when it is on already; in the one pop-up slot, never over another window; after a yes to the copy, the phone question follows at once.
// Which is due: lib/store-ask.js. The words and the yes: store-consent-ask.js. Guard: test/unit/renderer/store-ask-once.test.js.
import {slot as pops} from './popup-slot.js';
import {askPhoneCopy, askStore} from './store-consent-ask.js';

/** `on`: whether Always on is on. `pressed`: the person just turned it on, so the question follows their press (not held back by the one pop-up a day). */
export async function offerStore(on, {pressed = false, pilot = window.pilot, slot = pops, busy = () => !!document.querySelector('dialog[open]'), copy = askStore, phone = askPhoneCopy} = {}) {
  const next = on ? await pilot.storeAskDue().catch(() => null) : null;
  if (!next) return;
  const show = async question => {
    await pilot.storeAskShown(question);
    if (question.question === 'phone') return phone(question.id, {pilot});
    if (!await copy({pilot})) return;
    const then = await pilot.storeAskDue();   // the person's own yes: its follow-up is no pop-up out of nowhere
    if (then) await show(then);
  };
  const open = async () => {
    if (busy()) return false;
    show(next).catch(() => {});   // not awaited: the slot only needs to know that it opened
    return true;
  };
  if (pressed) slot.follow({open}); else slot.offer({id: 'store-copy', rank: 2, open});
}
