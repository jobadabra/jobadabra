// When the extension itself last moved, reloaded or pressed in a tab, for the log of a new page at a site's check. No imports: the modules that press and navigate all reach it.
const lastMoves = new Map(), KEPT_MS = 60 * 60 * 1000;   // tab id -> when; older entries are dropped, so closed tabs do not pile up in a long-lived worker

/** Records that the extension just moved, reloaded or pressed in this tab (msSinceOurMove reads it). */
export const noteMove = (tabId, now = Date.now()) => {
  for (const [id, at] of lastMoves) if (now - at > KEPT_MS) lastMoves.delete(id);
  lastMoves.set(tabId, now);
};
/** How long ago the extension itself moved, reloaded or pressed in this tab, ms; null when it did not in the last hour. */
export const msSinceOurMove = (tabId, now = Date.now()) => (lastMoves.has(tabId) && now - lastMoves.get(tabId) <= KEPT_MS ? now - lastMoves.get(tabId) : null);
