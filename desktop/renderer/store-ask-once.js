// The server-store questions on their own, from the running app: right after the person turns Always on on, or at the app's start when it is on already; in the one pop-up slot, never over another window; after a yes to the copy, the phone question follows at once.
// Which is due: lib/store-ask.js. The words and the yes: store-consent-ask.js. Guard: test/unit/renderer/store-ask-once.test.js.
import {slot as pops} from './popup-slot.js';
import {askPhoneCopy, askStore, bindWaiting} from './store-consent-ask.js';
import {PHONE_FAILED_WORDS} from './store-consent-words.js';

let toast = () => {};
/** The app's own pop-up (pages/startup.js toastMessage), handed in by app.js: importing it here would close an import cycle. */
export const bindStoreToast = show => { toast = show; bindWaiting(words => show({...words, target: {view: 'settings', section: 'connections'}})); };
const triedThisRun = new Set();   // phones whose "Allow" was not kept: asked again at the next start, not over and over
/** `on`: whether Always on is on. `pressed`: the person just turned it on, so the question follows their press (not held back by the one pop-up a day). */
export async function offerStore(on, {pressed = false, pilot = window.pilot, slot = pops, busy = () => !!document.querySelector('dialog[open]'), copy = askStore, phone = askPhoneCopy,
  say = async () => toast({...PHONE_FAILED_WORDS, target: {view: 'settings', section: 'connections'}, tone: 'warn'}), tried = triedThisRun} = {}) {
  const next = on ? await pilot.storeAskDue().catch(() => null) : null;
  if (!next || (next.question === 'phone' && tried.has(next.id))) return;
  const show = async question => {
    // The phone's is kept as asked only once answered: an "Allow" that did not arrive is asked again at the next start, and said now.
    if (question.question === 'phone') {
      if (await phone(question.id, {pilot}) !== 'failed') return pilot.storeAskShown(question);
      tried.add(question.id);
      return say();
    }
    await pilot.storeAskShown(question);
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
