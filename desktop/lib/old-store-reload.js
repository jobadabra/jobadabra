// The app's help for a Chrome Web Store copy too old to update itself: one more reload, once the store has a newer version. The server's tabs answer carries it as `latest` (lib/server.js handleTabs).
// Guard: desktop/test/unit/extension/old-store-reload.test.js.
//
// Why (13 Dec 2026, owner: "It should detect ... Or just do self update"): a copy from before 0.9.793 reloads once per version the app names, and a reload is what makes Chrome install an update it holds back
// until the extension is idle (ours never is while the app runs). The app names its version days before the store has it, so that one reload was spent on nothing and the downloaded update waited.
// Newer copies ask Chrome themselves (extension/store-update.js), so this ends by itself when no old copy is left.
import {newer} from './updater.js';

const UPDATES_ITSELF = '0.9.793';   // the first build with extension/store-update.js
export const ASK_AGAIN_MS = 60 * 60 * 1000;   // a reload before Chrome has downloaded the update changes nothing: again later, never at every report

/** "0.9.795" -> "0.9.795.1" -> "0.9.795.2": newer to the old copy (it compares every part), the same version to everyone else. */
const step = version => { const [a, b, c = 0, d = 0] = version.split('.'); return [a, b, c, Number(d) + 1].join('.'); };

/**
 * -> ask(report, now): the version to name so that an old store copy reloads, '' when it should hear the app's own.
 * report: {store (is it the Chrome Web Store's copy), version (its manifest's), reloadedFor (the version it last reloaded for), latest (the app's), newest (the store's, '' = not known), browser}. Asked at every report until the copy reloaded: it waits while a form is filled.
 */
export function createOldStoreReload() {
  const reloads = new Map();   // browser -> {reloadedFor, at}: when it was first seen with that reload behind it
  return ({store, version = '', reloadedFor = '', latest = '', newest = '', browser = ''}, now = Date.now()) => {
    if (!store || !version || !newer(UPDATES_ITSELF, version)) return '';
    const counts = reloadedFor && !newer(version, reloadedFor) ? reloadedFor : version;   // the version the old copy compares with: the higher of the two
    if (newer(latest, counts) || !newest || !newer(newest, version)) return '';   // the app's own version reloads it, or there is nothing newer to load
    const asked = reloadedFor.split('.').length > 3, known = reloads.get(browser);
    if (known?.reloadedFor !== reloadedFor) reloads.set(browser, {reloadedFor, at: now});
    if (asked && now - reloads.get(browser).at < ASK_AGAIN_MS) return '';
    return step(counts);
  };
}
