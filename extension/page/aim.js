// Where a real (debugger) press goes, and whether it still hits what it was meant for: the one place that measures a control for a trusted click (page/fill-menus.js, menu-pick.js, press-real.js,
// fill-verify.js, repair-act.js), asked again by the worker right before the click (flow.js, fill-verify.js, press-real.js, ladder/fill-climb.js).
// Why (23 Dec 2026, a live form, 5 of 6 fills): a list left open lay over its own button, so the press meant for the button took the row drawn there; that country's shorter format cut the phone
// number. The same run pressed 665 px above the page: the control was measured while the page was still scrolling smoothly.
// Invariants: scrolled at once, never smoothly; a press is refused only when ANOTHER control or choice is at the point (a plain layer, a label or a part of the control is no other one), or when the
// row measured there now says something else (a long list draws its rows again). Structure only, no words of a site. Guard: desktop/integration/extension/real-press-aim.test.mjs.
(() => {
  if (window.__jobadabraAim) return;
  const CONTROL = '[role=option], [role=menuitem], button, a, input, select, textarea, [role=combobox], [role=button], [role=radio], [role=checkbox]';
  const words = el => String(el.textContent || '').replace(/\s+/g, ' ').trim();
  const KEPT = 20;          // points remembered, the newest: more than one list of boxes (8), so an old point never speaks for a page that moved on
  const aims = new Map();   // 'x,y' -> the control measured there, and the words of a list's row then
  /** Scroll a control into view and measure where to press it (`left`: at most so far from its left edge). -> {x, y}, or null when it is not drawn. */
  const at = (el, {left = Infinity, block = 'center'} = {}) => {
    el.scrollIntoView?.({block, inline: 'nearest', behavior: 'instant'});
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    const spot = {x: Math.round(box.left + Math.min(left, box.width / 2)), y: Math.round(box.top + box.height / 2)};
    const key = `${spot.x},${spot.y}`;
    aims.delete(key);
    aims.set(key, {el, row: el.getAttribute?.('role') === 'option' ? words(el) : null});
    if (aims.size > KEPT) aims.delete(aims.keys().next().value);
    return spot;
  };
  // The element drawn at a point, also inside open shadow roots.
  const drawnAt = (x, y) => { let el = document.elementFromPoint(x, y); while (el?.shadowRoot) { const inner = el.shadowRoot.elementFromPoint(x, y); if (!inner || inner === el) break; el = inner; } return el; };
  /** Would a press at this point still hit the control measured there? true for a point nothing was measured at, false for one off the page (a control that is not drawn). */
  const hits = (x, y) => {
    if (x < 0 || y < 0) return false;
    const aim = aims.get(`${x},${y}`);
    if (!aim) return true;
    if (!aim.el.isConnected || (aim.row !== null && words(aim.el) !== aim.row)) return false;
    const there = drawnAt(x, y)?.closest?.(CONTROL);
    return !there || there === aim.el || aim.el.contains(there) || there.contains(aim.el) || [...(aim.el.labels || [])].some(label => label.contains(there));
  };
  window.__jobadabraAim = {at, hits};
})();
