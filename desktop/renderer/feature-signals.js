// Which features' buttons were really in front of the person, and the presses of the marked ones, for lib/feature-steps.js ("hard to find" or "seen and left"). Only the feature's
// fixed name leaves the window. Guard: test/unit/renderer/feature-signals.test.js.

/** feature -> its buttons. One built in code carries data-feature="<name>" instead of an id. */
export const BUTTONS = {
  record: '#iv-record', review: '#iv-save-review, [data-feature="review"]', prep: '#iv-glance-prep, [data-feature="prep"]', calendar: '[data-iv-tab="calendar"], [data-iv-go="calendar"]',
  tailor: '[data-feature="tailor"]', match: '[data-feature="match"]', apply: '[data-feature="apply"]', batch: '#apply-open', import: '#import-dialog, [data-add="import-open"]', questions: '#review-drawer-layer, [data-feature="questions"]',
  gmail: '#gmail-connect, #gmail-offer-yes, [data-service="gmail"]', linkedin: '#linkedin-yes, [data-service="linkedin-jobs"]', extension: '#ext-open-store, #extension-needed-go, [data-service="extension"]',
  telegram: '#notify-telegram-connect, #notify-moment-telegram, #set-telegram-save, [data-service="telegram"]', strategy: '[data-feature="strategy"]', reports: '#nav-reports',
};
const LOOK_MS = 2000;
const send = payload => { try { globalThis.window?.pilot?.usage?.(payload)?.catch?.(() => {}); } catch { /* the bridge is not there (gallery, tests): skip */ } };
/** Tells that a feature which is a screen of its own was opened, by any way in (a tab, a notification, ⌘K). */
export const featureOpened = feature => send({kind: 'feature', feature, act: 'pressed'});

/** True when the button can be read where it is: drawn, inside the window, and nothing (a dialog) lies over its middle. A disabled button can let the point through to its own row. */
export function inSight(button, page = globalThis.document, view = globalThis.window) {
  const box = button.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
  if (!box.width || !box.height || x < 0 || y < 0 || x >= view.innerWidth || y >= view.innerHeight) return false;
  const top = page.elementFromPoint(x, y);
  return !!top && (button === top || button.contains(top) || top === button.parentElement);
}

/** Looks for the features not seen yet in this window and tells each once. `find(selector)` gives a feature's buttons, `visible(button)` is inSight. */
export function createLooker({send, find, visible, buttons = BUTTONS}) {
  const left = new Set(Object.keys(buttons));
  return {
    look() { for (const name of left) if ([...find(buttons[name])].some(visible)) { left.delete(name); send({kind: 'feature', feature: name, act: 'seen'}); } return left.size; },
    press(target) { for (const [name, selector] of Object.entries(buttons)) if (target?.closest?.(selector)) send({kind: 'feature', feature: name, act: 'pressed'}); },
  };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && typeof document.elementFromPoint === 'function') {
  const looker = createLooker({send, find: selector => document.querySelectorAll(selector), visible: button => inSight(button)});
  const timer = setInterval(() => { if (!document.hidden && document.hasFocus() && !looker.look()) clearInterval(timer); }, LOOK_MS);
  timer?.unref?.();
  document.addEventListener('click', event => { if (event.isTrusted) looker.press(event.target); }, {capture: true, passive: true});
}
