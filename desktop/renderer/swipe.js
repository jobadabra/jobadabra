// The two-finger swipe back's rules (pure, no window; test/unit/renderer/swipe.test.js): which run of wheel events is a swipe, how far it pulled, when it goes back. Drawn by pages/swipe-back.js.
export const FULL = 160;      // pixels of sideways scroll that arm the step
export const QUIET_MS = 120;  // no event for this long: the gesture is over

/** A gesture that has not started: what wheel() takes first. */
export const start = () => ({kind: '', pulled: 0, peak: 0, fading: 0, last: -Infinity});

/**
 * One wheel event. `refused` (asked only at a gesture's first event) is why this place never swipes back. A gesture is one thing from its first movement: sideways toward back, or not a swipe until the fingers rest.
 * -> {state, pull: 0..1, fire}: fire once, when the pull is armed and the fingers have lifted (the momentum that follows dies down).
 */
export function wheel(state, {dx, dy, at}, refused = () => false) {
  let next = at - state.last > QUIET_MS ? start() : {...state};
  next.last = at;
  if (next.kind === '' && Math.abs(dx) + Math.abs(dy) >= 2) next.kind = dx < 0 && Math.abs(dx) > 2 * Math.abs(dy) && !refused() ? 'back' : 'no';
  if (next.kind !== 'back') return {state: next, pull: 0, fire: false};
  next.pulled = Math.max(0, next.pulled - dx);
  const size = Math.abs(dx);
  next.fading = size < next.peak / 4 ? next.fading + 1 : 0;
  next.peak = Math.max(next.peak, size);
  const pull = Math.min(1, next.pulled / FULL);
  if (next.fading >= 3 && pull === 1) return {state: {...next, kind: 'done'}, pull: 0, fire: true};
  return {state: next, pull, fire: false};
}

/** The fingers rested (QUIET_MS without an event): armed goes back, anything less slides away. -> {state, fire} */
export const rest = state => ({state: start(), fire: state.kind === 'back' && state.pulled >= FULL});

const TYPED = 'textarea, input:not([type]), input[type=text], input[type=search], input[type=email], input[type=url], input[type=number], input[type=tel]';
/** Words typed into a drawer that closing it would lose. */
export const holdsTyping = root => [...root?.querySelectorAll(TYPED) || []].some(box => box.value !== box.defaultValue);

/** True where a sideways swipe belongs to what is under the pointer: the live view, a terminal, anything that scrolls sideways, a dialog. */
export function takesSideways(target) {
  if (document.querySelector('dialog[open]') || target?.closest?.('.live-view, .xterm')) return true;
  for (let node = target; node && node !== document.body; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}
