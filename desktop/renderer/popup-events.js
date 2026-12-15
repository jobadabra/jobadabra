// Every pop-up in the window, counted (owner, 15 Dec 2026: "let's track all the clicks in any popups... let's see how often/many popups we show, what our users click"):
// one hook on the <dialog> element itself, so a new pop-up is counted with no code of its own. Sends `popup` {popup, how: shown | button | dismiss, action, secs} through the
// usage bridge (lib/analytics.js usageEvent checks it again; the Technical reports switch applies). Read on jobadabra-web /admin/growth/popups.
// Invariants: only names from the markup travel (the dialog's id or data-popup, the button's data-action, id, value or role), never a word on screen; a name not in the fixed
// shape is sent as 'unnamed' / 'button'; every press of a button inside is counted (a dialog of steps: Check, then Add), and a close with no press before it is one dismiss; system boxes, file pickers and the …Sync boxes are not dialogs here.
// Guard: test/unit/renderer/popup-events.test.js (no free text, every press, one dismiss), test/guards/rules/popup-ids.test.js (every dialog and question has a name).
export const NAME = /^[a-z][a-z0-9-]{0,39}$/;
export const ACTION = /^[a-z][a-z0-9_-]{0,39}$/;
const CLOSE = '[data-close], .dialog-close, .dialog-head button, .icon-button[aria-label], .icon-btn[aria-label]';   // ×, the head's button: closed without choosing

/** The pop-up's stable name: data-popup, else its id, when in the fixed shape; else 'unnamed' (the guard keeps that list empty). */
export const popupId = dialog => [dialog?.dataset?.popup, dialog?.id].find(name => name && NAME.test(name)) || 'unnamed';

/** The pressed button's stable name from its markup, never its text: data-action, id, a form button's value, else its role (primary, secondary, danger), else 'button'. */
export function actionOf(button) {
  const named = [button.dataset?.action, button.id, button.value].find(name => name && ACTION.test(String(name).toLowerCase()));
  if (named) return String(named).toLowerCase();
  // No text-only role: buttons are solid in this app (docs/rules/desktop-ui.md "Buttons are solid"; test/guards/rules/solid-buttons.test.js), so a dialog has none to name.
  return ['primary', 'danger-outline', 'danger', 'secondary'].find(role => button.classList?.contains(role)) || 'button';
}

const secondsSince = (from, now) => Math.min(3600, Math.max(0, Math.round((now - from) / 1000)));

/** The counting, with its outside parts handed in: `send(payload)`, `now()`. -> {opened(dialog), pressed(target), closed(dialog)}. */
export function createPopupEvents({send, now = Date.now}) {
  const open = new Map();   // dialog -> {at, answered}: only the open ones, so a dialog taken out of the page while open is found (gone())
  const say = (dialog, how, action = '') => send({kind: 'popup', popup: popupId(dialog), how, action, secs: how === 'shown' ? 0 : secondsSince(open.get(dialog)?.at ?? now(), now())});
  return {
    opened(dialog) { if (open.get(dialog) && dialog.open) return; open.set(dialog, {at: now(), answered: false}); say(dialog, 'shown'); },
    pressed(target) {
      const button = target?.closest?.('button'), dialog = button?.closest?.('dialog'), seen = dialog && open.get(dialog);
      if (!seen || !dialog.open) return;
      if (button.matches(CLOSE)) { if (!seen.answered) say(dialog, 'dismiss', 'close'); seen.answered = true; return; }
      seen.answered = true;
      say(dialog, 'button', actionOf(button));
    },
    closed(dialog) { const seen = open.get(dialog); if (!seen) return; if (!seen.answered) say(dialog, 'dismiss', ''); open.delete(dialog); },   // say first: its seconds are read from the entry (review of #4784)
    // A dialog removed from the page while open (ai-switch-guard.js replaces its old one) fires no close: it is a close all the same (review of #4784).
    gone() { for (const dialog of [...open.keys()]) if (!dialog.isConnected) this.closed(dialog); },
  };
}

/** Puts the hook on every <dialog> of `win` once: showModal/show say "shown", a press inside an open one says which button, a close without one says "dismiss" (Esc, a click outside, code). */
export function installPopupEvents(win = window, send = payload => { try { win.pilot?.usage?.(payload)?.catch?.(() => {}); } catch { /* no bridge: the gallery, tests */ } }) {
  const proto = win.HTMLDialogElement?.prototype;
  if (!proto || proto.showModal.counted) return null;
  const events = createPopupEvents({send});
  for (const method of ['showModal', 'show']) {
    const original = proto[method];
    proto[method] = function counted(...args) { const was = this.open; const out = original.apply(this, args); if (!was) events.opened(this); return out; };
    proto[method].counted = true;
  }
  win.document.addEventListener('click', event => events.pressed(event.target), {capture: true});
  // A close in code is seen at once: the app's own questions close and remove their dialog in one go, and a removed dialog's 'close' event reaches no listener.
  const close = proto.close;
  proto.close = function counted(...args) { const was = this.open; const out = close.apply(this, args); if (was) events.closed(this); return out; };
  new win.MutationObserver(() => events.gone()).observe(win.document.body, {childList: true, subtree: true});
  win.document.addEventListener('close', event => { if (event.target instanceof win.HTMLDialogElement) events.closed(event.target); }, {capture: true});   // Esc and form closes; 'close' does not bubble: the capture phase sees it
  return events;
}
