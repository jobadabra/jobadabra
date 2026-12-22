// What the form holds at the moment of Send, added to the fill's own row in the person's store: an answer the person changed after the fill is then what Application -> Submitted shows (A211).
// The values go to the app's run record and nowhere else: never a log, a snapshot or an AI. Guard: app-core/test/held-at-send.test.js.
import {apiFor, inPage, settings} from './flow.js';
import {pageKey} from './tab-pages.js';

const WAIT_MS = 500;   // a page that does not answer never holds a Send back: the row keeps what the fill read
const read = tabId => Promise.race([inPage(tabId, () => window.__jobadabraHeldAtPress?.() || []).catch(() => []), new Promise(done => { setTimeout(done, WAIT_MS, []); })]);

/** Keeps the id of the row this tab's fill was logged under, with the page it filled: a tab that went on to another form must not write into this job's row. */
export const keepRun = (tab, id) => chrome.storage.session.set({[`runid:${tab.id}`]: {id: String(id), page: pageKey(tab.url)}});

/** Reads the form in `tab` ({id, url}) at its Send, at once. Resolves to keep(): corrects the fill's row with it, without waiting for the app. Never rejects. */
export async function heldAtSend(tab) {
  const key = `runid:${tab.id}`, [held, {[key]: run}] = await Promise.all([read(tab.id), chrome.storage.session.get(key).catch(() => ({}))]);
  return () => { if (run?.page === pageKey(tab.url) && held?.length) settings().then(config => apiFor(tab.id, config, '/extension/run', {method: 'POST', body: JSON.stringify({update: run.id, held})})).catch(() => {}); };
}
