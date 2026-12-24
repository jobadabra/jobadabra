// A list our own opening left standing over the form (page/fill-menus.js __jobadabraLeftOpen): closed before the next control is filled, and said in the log.
// Why (24 Dec 2026, seen live): the Country list, opened to read its choices, stood open for the whole fill in 12 of 63 fills; no press reached the question under it, which stayed empty.
// Invariants: only a list we opened; the page's own way first (the cursor in and out), then real presses, each checked; nothing is picked. Imports nothing: `page` runs a function in the page, `click` is a real press.
// Used by flow.js. Guards: app-core/test/phone-country.test.js, desktop/e2e/recorded/read-menu-stays-open-1.
const look = page => page(() => window.__jobadabraLeftOpen?.() ?? null);

/** Closes such a list. -> null when none stood open, else {field, how: 'cursor' | 'press' | 'press beside' | 'not closed'}. */
export async function closeLeftOpen(page, click) {
  let open = await look(page);
  if (!open) return null;
  const field = String(open.label).slice(0, 60);
  if (open.closed) return {field, how: 'cursor'};
  for (const [how, press] of [['press', () => click(open.x, open.y)], ['press beside', () => click(5, 5)]]) {
    await press();
    const next = await look(page);
    if (!next || next.closed) return {field, how};
    open = next;
  }
  return {field, how: 'not closed'};
}

// Sites where such a list could not be closed: their menus are not opened to be read again. Reading choices is a help, the question under the list is the form's. Kept on this computer, the newest 50.
const KEY = 'listsNotClosed';
const hostOf = url => { try { return new URL(url).host; } catch { return ''; } };
/** Whether the menus of the page at `url` may be opened to read their choices. `storage`: chrome.storage.local. */
export const mayReadLists = async (storage, url) => !((await storage.get(KEY).catch(() => ({})))?.[KEY] || []).includes(hostOf(url));
/** Remembers the site of `url` as one whose lists stay open. */
export const noteNotClosed = async (storage, url) => {
  const host = hostOf(url), kept = (await storage.get(KEY).catch(() => ({})))?.[KEY] || [];
  if (host && !kept.includes(host)) await storage.set({[KEY]: [...kept, host].slice(-50)});
};
