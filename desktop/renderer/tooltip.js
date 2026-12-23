// One tooltip of our own for every icon-only button (owner, 22 Dec 2026, A149: "let's add tooltips to all the buttons that are just icons"): the native title was slow and lost on a redraw.
// Delegated on the document, so a button the page draws again keeps it. The name is the button's aria-label (kept); a native title is moved to data-tip so there are never two.
const SHOW_MS = 300, GAP = 6, EDGE = 8;
let tip = null, timer = 0, current = null;

/** -> the words a button's tooltip shows, or a cut line's whole text; '' for a button with text of its own (unless it is off for now and says why). Moves a native title out of the way. */
export function tipOf(button) {
  if (button?.dataset?.tipWhole) return button.dataset.tipWhole;   // a line cut to fit: the whole text (A231)
  if (!button?.matches?.('button, [role="button"]')) return '';
  if (button.textContent.trim()) return button.getAttribute('aria-disabled') === 'true' ? button.dataset.tip || '' : '';   // a button that is off for now says why (the drawer's Send)
  const title = button.getAttribute('title');
  if (title) { button.dataset.tip = title; button.removeAttribute('title'); }   // a title set again later (Pause → Resume) replaces the words kept before
  return (button.dataset.tip || button.getAttribute('aria-label') || '').replace(/^[^\p{L}\p{N}]+/u, '');   // the icon is already on the button: no glyph at the start of the words
}
/** Where the tooltip goes: under the button, centred, inside the window; above it when there is no room below. */
export function place(box, size, view) {
  const left = Math.min(Math.max(EDGE, box.left + box.width / 2 - size.width / 2), view.width - size.width - EDGE);
  const below = box.bottom + GAP + size.height <= view.height - EDGE;
  return {left, top: below ? box.bottom + GAP : Math.max(EDGE, box.top - GAP - size.height)};
}
function hide() {
  clearTimeout(timer);
  current = null;
  if (tip) tip.hidden = true;
}
/** Shows the tooltip of `button` under it now (hover and focus call this; a picture calls it too). Nothing happens for a button with words of its own or one no longer in the page. */
export function show(button) {
  const words = tipOf(button);
  if (!words || !button.isConnected) return;
  tip = tip || Object.assign(document.createElement('div'), {className: 'ui-tooltip', role: 'tooltip', hidden: true});
  if (!tip.isConnected) document.body.append(tip);
  current = button;
  tip.textContent = words;
  tip.classList.toggle('is-long', !!button.dataset.tipWhole);
  tip.hidden = false;
  const at = place(button.getBoundingClientRect(), tip.getBoundingClientRect(), {width: window.innerWidth, height: window.innerHeight});
  tip.style.left = `${at.left}px`;
  tip.style.top = `${at.top}px`;
}
const buttonOf = event => event.target?.closest?.('button, [role="button"], [data-tip-whole]');
/** Starts the tooltips: after ~300 ms on hover, at once on keyboard focus; Escape, a press or a scroll closes it. */
export function installTooltips(root = document) {
  root.addEventListener('mouseover', event => {
    const button = buttonOf(event);
    if (!button || button === current || !tipOf(button)) return;
    hide();
    timer = setTimeout(() => show(button), SHOW_MS);
  });
  root.addEventListener('mouseout', event => { if (buttonOf(event) && !buttonOf({target: event.relatedTarget})?.isSameNode?.(buttonOf(event))) hide(); });
  root.addEventListener('focusin', event => { const button = buttonOf(event); if (button && tipOf(button) && button.matches(':focus-visible')) show(button); });
  root.addEventListener('focusout', hide);
  root.addEventListener('mousedown', hide, true);
  root.addEventListener('scroll', hide, true);
  root.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); }, true);
}
