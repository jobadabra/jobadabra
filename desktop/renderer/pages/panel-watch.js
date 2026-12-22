// A person going in circles: the same side panel opened and closed 3 times in a minute on the same thing (the same job, the same application) is told once as a struggle, with the panel's fixed id and the number.
// Why (owner, 21 Dec 2026: "detect all bugs/failures/problems/errors on every installation and act on them before user stop using the app"; the A61 day: a panel opened again and again because it never showed
// what the person looked for): docs/superpowers/specs/2026-12-21-catch-problems-first.md, "The person struggles".
// Invariants:
//   - only the panel's fixed id (panel-job, panel-session, panel-review, panel-notices), the code "circle" and the number leave; what the panel showed is compared in this window only and never sent;
//   - three different jobs opened one after the other is ordinary reading, not a circle: the count is per panel AND what it showed;
//   - it only watches: no panel is opened, closed or delayed, and a failure here is swallowed.
// Guard: test/unit/renderer/panel-watch.test.js.
export const PANELS = {'job-drawer-layer': 'panel-job', 'ss-drawer-layer': 'panel-session', 'review-drawer-layer': 'panel-review', 'notices-layer': 'panel-notices'};
export const CIRCLE = {times: 3, ms: 60_000};

/** The counter with its parts handed in, so a test needs no window. `tell(fields)` sends the report. -> closed(layerId, shown): call when a panel closes, with the words that say what it showed (kept here). */
export function createPanelWatch({tell, now = Date.now}) {
  const closes = new Map();   // panel + what it showed -> the times it was closed
  return (layer, shown = '') => {
    try {
      const panel = PANELS[layer];
      if (!panel) return;
      const key = `${panel}\n${shown}`, recent = [...(closes.get(key) || []).filter(at => now() - at < CIRCLE.ms), now()];
      for (const [other, times] of closes) if (!times.some(at => now() - at < CIRCLE.ms)) closes.delete(other);   // nothing is kept past its minute
      closes.set(key, recent.length >= CIRCLE.times ? [] : recent);
      if (recent.length >= CIRCLE.times) tell({signal: 'struggle', button: panel, code: 'circle', n: recent.length});
    } catch (error) { console.warn(`panel-watch: ${error.message}`); }
  };
}

/** Watches the four side panels of this window: a panel that becomes hidden was closed (it was open before, so each close is one open-and-close). `tell`: where a circle goes (the app's reporter). */
export function watchPanelCircles(tell = fields => { window.pilot.telemetryRecord('problem', fields).catch(() => {}); }) {
  if (typeof MutationObserver !== 'function') return;   // a unit test's tiny DOM
  const closed = createPanelWatch({tell});
  const shownIn = layer => (layer.querySelector('.jd-title, h2, h1')?.textContent || '').trim().slice(0, 200);
  const last = new Map();   // layer id -> what it showed while open: read at open and at every change, because a closing panel may be emptied first
  for (const id of Object.keys(PANELS)) {
    const layer = document.getElementById(id);
    if (!layer) continue;
    new MutationObserver(() => {
      if (layer.hidden) { if (last.has(id)) closed(id, last.get(id)); last.delete(id); } else last.set(id, shownIn(layer) || last.get(id) || '');
    }).observe(layer, {attributes: true, attributeFilter: ['hidden'], subtree: true, childList: true, characterData: true});
  }
}
