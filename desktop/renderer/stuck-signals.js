// Where a person gets stuck (for PostHog, through usage-signals.js): a button pressed with nothing happening, or pressed again and again. Only the button's fixed name from the
// page's markup, a count and yes/no, never its text. Guard: test/unit/renderer/stuck-signals.test.js.
import {controlName, usage} from './usage-signals.js';

// Why our own watch and not PostHog's rage and dead clicks (13 Dec 2026, owner's yes to anonymous signals): those need its SDK with autocapture, which reads the pressed element's text (a company, a job, a mail).
export const SETTLE_MS = 1000;   // "nothing happened": the page did not change for this long after the press
const AGAIN = 3, SPOT = 24, MOST = 50;
const PRESSABLE = 'button, a[href], summary, [role="button"], [role="tab"], [role="option"], [role="menuitem"], [data-command], [data-view], [data-settings-go]';
const SKIP = 'input, textarea, select, label, [contenteditable=""], [contenteditable="true"], [aria-selected="true"], [aria-current="page"], :disabled';   // a field, or the tab that is already open
const NAME = /^[a-z][a-z0-9_-]{0,29}$/;

/** The pressed button as {control, part}: the named place it sits in, and its own id or first class. Null when it is not a button or has no name. */
export function pressed(target) {
  const button = target?.closest?.(PRESSABLE);
  if (!button || target.closest(SKIP) || button.closest(SKIP)) return null;
  const control = controlName(button), own = [button.id, String(button.getAttribute?.('class') || '').split(/\s+/)[0]].find(name => name && NAME.test(name));
  return control ? {control, part: own || 'button'} : null;
}

/** Where on the screen a press landed. A keyboard press (Enter or Space: detail 0) has no pointer place, so the button's own place stands in: rows of one list stay apart. */
export function spotOf(event) {
  if (event.detail !== 0) return {x: event.clientX, y: event.clientY};
  const box = event.target.getBoundingClientRect();
  return {x: box.left + box.width / 2, y: box.top + box.height / 2};
}

/** Presses on one spot are one story, told once when it ends: nothing changed after them, or three or more in a row. */
export function createStuck({send, later = setTimeout, cancel = clearTimeout}) {
  let story = null, timer = null;
  const end = settled => {
    cancel(timer);
    const told = story; story = null;
    if (!told || !(told.presses >= AGAIN || (settled && !told.changed))) return;   // cut short by another press: too early to say that nothing happened
    send({control: told.control, part: told.part, presses: Math.min(told.presses, MOST), changed: told.changed});
  };
  return {
    changed() { if (story) story.changed = true; },
    press({control, part, x, y}) {
      const same = story && story.control === control && story.part === part && Math.abs(story.x - x) <= SPOT && Math.abs(story.y - y) <= SPOT;
      if (!same) { end(false); story = {control, part, x, y, presses: 0, changed: false}; }
      story.presses += 1;
      cancel(timer);
      timer = later(() => end(true), SETTLE_MS);
      timer?.unref?.();
    },
  };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && typeof MutationObserver !== 'undefined') {
  const stuck = createStuck({send: usage.stuck}), changed = () => stuck.changed();
  const watch = new MutationObserver(changed);
  let off = null;
  document.addEventListener('click', event => {
    const button = event.isTrusted ? pressed(event.target) : null;
    if (!button) return;
    // The page is watched only around a press, so a long list costs nothing the rest of the time.
    watch.observe(document, {subtree: true, childList: true, attributes: true, characterData: true});
    clearTimeout(off);
    off = setTimeout(() => watch.disconnect(), SETTLE_MS + 100);
    stuck.press({...button, ...spotOf(event)});
  }, {capture: true, passive: true});
  document.addEventListener('scroll', changed, {capture: true, passive: true});
  window.addEventListener('blur', changed);   // it opened another window or app
}
