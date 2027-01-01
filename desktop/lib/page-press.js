// Is the person's click or key in the live view on the button the AI named as this form's Submit, and if so, holding it as their press before the page gets it (lib/live-view-handlers.js beforePress).
// Why (1 Jan 2027, double-send table): the press was known only once the page answered, so the app's Send, a refill and our site went on as if nobody had pressed. It only holds; it never presses.
// Not seen here: a button in a frame of another site, a form not judged ready (no button named), and Enter in a field. The extension's watcher still hears those after the click.
// A button held for over a second and then refused by the page does not match its refusal: the press stays held and the app asks "did it go?".
// Guard: desktop/integration/app/page-press.test.js.
const HIT = (point, want) => {
  const plain = text => String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 80);   // as live.mjs BUTTON_AT finds the same button
  const words = el => plain(el.innerText || el.value || el.getAttribute('aria-label'));
  const at = root => (point ? root.elementFromPoint(point.x, point.y) : root.activeElement);
  let element = at(globalThis.document);   // runs in the page
  for (let inner = element?.shadowRoot && at(element.shadowRoot); inner && inner !== element; inner = element.shadowRoot && at(element.shadowRoot)) element = inner;
  const control = element?.closest('button,input[type=submit],input[type=button],input[type=image],a,[role=button]');
  if (control) return words(control) === want;
  return false;   // never a field: a space in a name, or Enter picking from a list, is no Submit. An Enter that does send is heard from the page's own submit event.
};

/** Whether `message` (the view's mouse or key press) lands on the button worded `control` on the page behind `cdp`. */
export async function onControl(cdp, message, control) {
  const want = String(control || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 80);
  if (!want) return false;
  const point = message.t === 'mouse' ? {x: Number(message.x) || 0, y: Number(message.y) || 0} : null;
  const {result} = await cdp.send('Runtime.evaluate', {expression: `(${HIT})(${JSON.stringify(point)}, ${JSON.stringify(want)})`, returnByValue: true});
  return result?.value === true;
}

/** The live view's note of the person's press: held like a press in Chrome. The store write is not awaited: the click goes on to the page at once. */
export function createPagePress({item, background, log, now = Date.now}) {
  return async (session, cdp, message) => {
    const url = item(session)?.url, control = url && await background().submitControl(session, null, {seen: true});
    if (!control || !await onControl(cdp, message, control)) return;
    void background().personPress('submit-pressed', url, {session, press: now(), view: true})
      .catch(error => log('apply', 'a Submit in the live view could not be marked', {session, error: String(error?.message || error).slice(0, 200)}));
  };
}
