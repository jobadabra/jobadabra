// The one overlay the app shows at a time: Recent activity and a job's drawer take turns, never stack (owner, 10 Oct 2026). Each registers
// how to close and reopen itself; opening one closes the other and says which it displaced, so "Back to Recent activity" can reopen it.
const surfaces = new Map();

// back: what Back does while it shows (default: close). root: its element, so a swipe never throws away words typed in it.
export function registerOverlay(name, {close, open, back = close, root = () => null}) { surfaces.set(name, {close, open, back, root, shown: false}); }
/** The overlay showing now, or null. -> {name, back, root} */
export function shownOverlay() {
  for (const [name, surface] of surfaces) if (surface.shown) return {name, back: surface.back, root: surface.root};
  return null;
}

// `name` is about to show: whatever else is showing closes. Returns the name it displaced, or ''.
export function claimOverlay(name) {
  let displaced = '';
  for (const [other, surface] of surfaces) {
    if (other === name || !surface.shown) continue;
    displaced = other;
    surface.close();
  }
  if (surfaces.has(name)) surfaces.get(name).shown = true;
  return displaced;
}

/** True when this Escape is for the panel itself: nothing on top has taken it, and no dialog is open over the panel (that Escape closes the dialog, and the person is back in the panel).
 *  Why (14 Dec 2026, a user: pressing Send feedback closed the run and its log): every panel's Escape asks here, so a dialog opened over one never closes both. */
export const escapesPanel = event => event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]');

export function releaseOverlay(name) { if (surfaces.has(name)) surfaces.get(name).shown = false; }
export function reopenOverlay(name) { surfaces.get(name)?.open(); }
