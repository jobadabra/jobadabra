// The person's Stop, the app's side (owner, 13 Oct 2026: "a way to stop"; extension/stop.js is the other): once the extension says it stopped, every live application form session says so,
// whatever step it was at, and the card offers Reopen form (the person's own Apply) to start it again; the person's start on a tab (startForm) takes its session out of "Stopped".
// Pure over the terminals' own functions. Guard: desktop/test/unit/extension/stop-request.test.js.

/** Marks every live form stopped with its trigger's origin; returns how many changed (zero when already stopped). */
export function stopLiveForms({list, noteStopped}, source = 'user') {
  let changed = 0;
  for (const session of list()) if (session.kind === 'form' && !session.outcome && noteStopped(session.id, source)) changed++;
  return changed;
}

// Which forms a browser holds: the app's hidden browser the background ones, the person's own browsers the rest.
const heldBy = owned => session => !!session.background === owned;
/**
 * The extension in one browser said it stopped (`event`: {source, browser, owned}). Chrome's own Cancel ends only that browser's forms, and so does a browser that `answered` the app's Stop
 * (the app marked every form when it was pressed; what the person started elsewhere since goes on). Any other stop, or a browser the app cannot tell (an older extension), ends every form.
 * Why (owner, 19 Dec 2026, asked in session fa: "Only that browser (Recommended)"): one Cancel in the person's Chrome had ended 17 forms, the hidden browser's included.
 * -> {marked: the session ids newly stopped, everywhere: whether it was meant for every browser}. Guard: desktop/test/guards/safety/stop-own-browser.test.js.
 */
export function stopFrom({list, noteStopped}, event = {}, answered = false) {
  const own = (event?.source === 'browser' || answered) && typeof event?.owned === 'boolean' && !!event.browser;
  const holds = own ? heldBy(event.owned) : () => true;
  const marked = list().filter(session => session.kind === 'form' && !session.outcome && holds(session) && noteStopped(session.id, event?.source || 'unknown')).map(session => session.id);
  return {marked, everywhere: !own};
}

/** How long the app's Stop is asked: an extension that was not running then must not stop a fill the person starts later. */
export const STOP_ASK_MS = 2 * 60 * 1000;
/**
 * The app's Stop on its way to the extensions: each browser connected when it was pressed is asked until that browser says it stopped. A browser is {browser: its id, owned: the app's hidden one}.
 * Why (19 Dec 2026): the first browser's word ended the request, so a second one could go on filling. With no browser known, whoever reports first hears it.
 */
export function createStopAsk({now = Date.now} = {}) {
  let id = '', at = 0, waiting = null;   // waiting: the browsers still to hear it; null: none was known
  const live = () => (id && now() - at < STOP_ASK_MS ? id : '');
  const same = who => each => (who?.browser ? each.browser === who.browser : each.owned === (who?.owned === true));   // no id (an older extension): the person's browsers answer together, never for the hidden one
  return {
    request(browsers = []) {
      id = `stop-${now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`; at = now();
      waiting = browsers.length ? [...browsers] : null;
      return id;
    },
    /** The request while any browser still has to hear it, else ''. */
    asked: live,
    /** The request for this browser, '' once it heard it or when it was not there. */
    askedOf: who => (live() && (!waiting || waiting.some(same(who))) ? id : ''),
    /** This browser says it stopped. -> whether that answers the app's Stop. */
    heard(who) {
      if (!live() || (waiting && !waiting.some(same(who)))) return false;
      waiting = waiting && waiting.filter(each => !same(who)(each));
      if (!waiting?.length) id = '';
      return true;
    },
  };
}

// The person started the extension again on one tab (the panel's Fill, Check form again, the popup's Apply on this page): that tab's session leaves "Stopped" at once, as Reopen form
// does (owner, 27 Oct 2026: the app still said "You stopped the extension" while the form filled again). Other stopped sessions stay stopped: their pages still are.
// -> the session id it started again, or '' (no session follows that tab, or it was not stopped).
export function startForm({get, clearStuck}, sessionOfTab, tab) {
  const id = sessionOfTab(Number(tab));
  if (!id || get(id)?.stuck !== 'stopped') return '';
  clearStuck(id);
  return id;
}
