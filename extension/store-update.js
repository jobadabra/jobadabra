// A Chrome Web Store copy's own update: asks Chrome to look in the store when the app expects a newer extension, and says when a downloaded one may be loaded (extension/tab-report.js).
// Guard: desktop/test/unit/extension/extension-store-update.test.js.
//
// Why (12 Dec 2026, owner: "I think I'm not having the latest chrome extension"): Chrome looks in the store on its own schedule, hours apart, so after an app update the old copy kept filling.
// Until now a store copy reloaded itself once for the app's version, which loads the same old files: only an update Chrome has downloaded can change them.
//
// State, in chrome.storage.local so it outlives the worker: `storeAsked` {latest, at, status} the last look; `storeReady` the version Chrome downloaded; `storeLoaded` the version it last reloaded for.

const STORE_UPDATES = 'https://clients2.google.com/service/update2/crx';   // Chrome writes this address into the manifest of every store copy; an unpacked one has none
export const ASK_EVERY_MS = 6 * 60 * 60 * 1000;   // Chrome refuses frequent looks ("throttled"), and the store may lack the version for days (its review, a beta app)

/** Was this copy installed from the Chrome Web Store? manifest: chrome.runtime.getManifest(). */
export const storeCopy = manifest => String(manifest?.update_url || '').startsWith(STORE_UPDATES);

/** Is it time to ask the store? The app must expect a newer version than this copy; then at once for a version not asked for yet, else every ASK_EVERY_MS. asked: the last look, or undefined. */
export function askNow({latest, running, asked, now, newer}) {
  if (!latest || !newer(latest, running)) return false;
  return asked?.latest !== latest || now - asked.at >= ASK_EVERY_MS;
}

/** Asks Chrome to look in the store when it is time. Chrome then downloads what it finds and fires onUpdateAvailable. -> the look's status, or '' when none was made. */
export async function askStore({latest, running, newer, now = Date.now()}) {
  const {storeAsked} = await chrome.storage.local.get('storeAsked');
  if (!askNow({latest, running, asked: storeAsked, now, newer})) return '';
  await chrome.storage.local.set({storeAsked: {latest, at: now, status: ''}});   // before the look: a report during it, or a look that fails, does not ask again
  const status = String((await chrome.runtime.requestUpdateCheck())?.status || '');
  await chrome.storage.local.set({storeAsked: {latest, at: now, status}});
  return status;
}

/** Remembers the version Chrome downloaded, then calls `then` (a report, which loads it when nothing is being filled). Registered while the worker starts, so the event can wake it. */
export function watchStore(then) {
  chrome.runtime.onUpdateAvailable?.addListener(async ({version}) => { await chrome.storage.local.set({storeReady: String(version || '')}); await then(); });
}

/**
 * What the settings page says beside the version: 'current' | 'update' (there is a newer one to load) | 'on-way' (the store has none yet) | '' (not known, e.g. Chrome refused the look).
 * latest: the version the app expects; running: the one this copy counts as; store: is this a store copy; asked, ready: `storeAsked` and `storeReady`.
 */
export function standingOf({latest, running, store, asked, ready, newer}) {
  if (!latest) return '';
  if (!newer(latest, running)) return 'current';
  if (!store || (ready && newer(ready, running))) return 'update';
  return {update_available: 'update', no_update: 'on-way'}[asked?.status] || '';
}

/** What a store copy may reload for, in mayReloadSelf's words: the downloaded version, once; never the app's. */
export async function storeTarget(running) {
  const {storeReady = '', storeLoaded = ''} = await chrome.storage.local.get(['storeReady', 'storeLoaded']);
  return {latest: storeReady, running, reloadedFor: storeLoaded};
}
