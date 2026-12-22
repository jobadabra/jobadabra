// Two fingers on the touchpad go back, as in Chrome (owner, 22 Dec 2026), and ⌘[ does the same: an open drawer closes first, then the opened detail, then the page before. Only a view changes: nothing is sent, cancelled or submitted.
import {el} from '../components.js';
import {QUIET_MS, holdsTyping, rest, start, takesSideways, wheel} from '../swipe.js';
import {canGoBack, go} from './nav-history.js';
import {shownOverlay} from '../overlay-slot.js';

/** Back, one step: -> false when there is nothing to do. */
export function stepBack() {
  if (document.querySelector('dialog[open]')) return false;
  const overlay = shownOverlay();
  if (overlay && overlay.name !== 'activity') { overlay.back(); return true; }   // Recent activity is a step of the history itself
  if (!canGoBack()) return false;
  go('back');
  return true;
}
const hasBack = () => { const overlay = shownOverlay(); return overlay && overlay.name !== 'activity' ? !holdsTyping(overlay.root()) : canGoBack(); };

/** Starts listening for the two-finger swipe, only where the system allows it (lib/swipe-handlers.js); draws the arrow. */
export async function initSwipeBack() {
  if (!await window.pilot.swipeAllowed?.()) return;   // macOS "Swipe between pages" off, or not a Mac
  const arrow = el('div', 'swipe-arrow', '←');
  arrow.setAttribute('aria-hidden', 'true');
  document.body.append(arrow);
  let gesture = start(), timer = 0;
  const draw = pull => {
    arrow.classList.toggle('is-pulled', pull > 0);
    arrow.classList.toggle('is-armed', pull === 1);
    arrow.style.setProperty('--pull', String(pull));
  };
  document.addEventListener('wheel', event => {
    if (event.ctrlKey || event.deltaMode !== 0) return;   // a pinch, or a wheel that counts in lines
    const result = wheel(gesture, {dx: event.deltaX, dy: event.deltaY, at: event.timeStamp}, () => takesSideways(event.target) || !hasBack());
    gesture = result.state;
    draw(result.pull);
    if (result.fire) stepBack();
    clearTimeout(timer);
    timer = setTimeout(() => { const done = rest(gesture); gesture = done.state; draw(0); if (done.fire) stepBack(); }, QUIET_MS);
  }, {passive: true});
}
