// Where the pop-ups (#toasts) sit: top right, or beside an open side panel so they never cover its × or its buttons; with no room beside it, they wait.
// Why (15 Dec 2026, beta 0.9.58, owner via AskUserQuestion: "A: beside the panel (Recommended)"): four notices lay over "Questions to review"'s Close for 28 s and the wizard could not close it.

export const EDGE = 16, WIDTH = 340;   // style.css .toasts: 16 px from the window's edge, 340 px wide
const LAYERS = ['job-drawer-layer', 'review-drawer-layer', 'notices-layer', 'ss-drawer-layer'];   // index.html: the side panels (job-drawer.css .job-drawer)

/** panelLeft: the open panel's left edge in px, or null when none is open; -> {right: px from the window's right edge, waiting: no room beside the panel}. */
export function toastPlace(panelLeft, windowWidth) {
  if (panelLeft === null || panelLeft === undefined) return {right: EDGE, waiting: false};
  const right = Math.max(EDGE, windowWidth - panelLeft + EDGE);
  return {right, waiting: windowWidth - right - WIDTH < EDGE};
}

/** The left edge of the side panel that is open, or null. */
function openPanelLeft() {
  for (const id of LAYERS) {
    const layer = document.getElementById(id);
    const panel = layer && !layer.hidden ? layer.querySelector('.job-drawer') : null;
    const box = panel?.getBoundingClientRect?.();
    if (box?.width) return box.left;
  }
  return null;
}

let box = null;
/** #toasts, on the page. A dialog the pop-ups were in (startup.js overDialog) can go with no `close` event, or before it arrives, and take them along: they come back to the window.
 *  Why (30 Dec 2026, JOBADABRA-APP-7G): every later notice then threw on a null #toasts. */
export function toastsBox() {
  box = document.getElementById('toasts') || box;
  if (box && !box.isConnected) document.body.append(box);
  return box;
}

/** Puts #toasts where it covers nothing. While they wait, each toast's clock stops (own-popup.js goesByItself listens for these two events). */
export function placeToasts(toasts = document.getElementById('toasts')) {
  if (!toasts) return;
  const inDialog = toasts.parentElement !== document.body;   // inside an open modal dialog (startup.js overDialog): the dialog covers the panels
  const {right, waiting} = inDialog ? toastPlace(null, 0) : toastPlace(openPanelLeft(), window.innerWidth);
  toasts.style.right = `${right}px`;
  if (toasts.classList.contains('toasts-waiting') === waiting) return;
  toasts.classList.toggle('toasts-waiting', waiting);
  for (const toast of toasts.children) toast.dispatchEvent(new Event(waiting ? 'toast-wait' : 'toast-show'));
}

/** Places #toasts again whenever a side panel opens, closes, changes width (the job panel's Expand) or the window changes size.
 *  Why (15 Dec 2026, Claude review of #4767): watching `hidden` alone missed Expand, and read the width before the panel was drawn; a panel's own size is the signal. */
export function watchPanels() {
  if (typeof ResizeObserver === 'function') {
    const sized = new ResizeObserver(() => placeToasts());
    for (const id of LAYERS) for (const panel of document.getElementById(id)?.querySelectorAll('.job-drawer') || []) sized.observe(panel);
  }
  if (typeof MutationObserver === 'function') {   // a window without them (a unit test's tiny DOM) places them at each toast only
    const shown = new MutationObserver(() => placeToasts());
    for (const id of LAYERS) { const layer = document.getElementById(id); if (layer) shown.observe(layer, {attributes: true, attributeFilter: ['hidden']}); }
  }
  window.addEventListener('resize', () => placeToasts());
}

/** Shows a toast that can wait (`show`) once no other one is up and the person is not typing in the drawer, so two never come together at a batch's end (owner's picture, 23 Dec 2026). */
export function whenClear(toasts, show, set = setTimeout) {
  const typing = document.activeElement?.closest?.('#ss-drawer') && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if (!toasts.children.length && !typing) { show(); return; }
  set(() => whenClear(toasts, show, set), 1000);
}
