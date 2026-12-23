// What the form holds at the moment of Send, added to the fill's own row in the person's store: an answer the person changed after the fill is then what Application -> Submitted shows (A211).
// The values go to the app's run record, and to its record of how each answer came about (a changed answer is a correction), and nowhere else: never a log, a snapshot or an AI. Guard: app-core/test/held-at-send.test.js.
import {apiFor, inPage, settings, usesApp} from './flow.js';
import {privateLabels, runOf} from './run-row.js';

const WAIT_MS = 500;   // a page that does not answer never holds a Send back: the row keeps what the fill read
const read = tabId => Promise.race([inPage(tabId, () => window.__jobadabraHeldAtPress?.() || []).catch(() => []), new Promise(done => { setTimeout(done, WAIT_MS, []); })]);

/** Reads the form in `tab` ({id, url}) at its Send, at once. Resolves to keep(): corrects the fill's row with it, without waiting for the app. Never rejects. */
export async function heldAtSend(tab) {
  const [held, {id, job}, hidden] = await Promise.all([read(tab.id), runOf(tab), privateLabels(tab)]);
  return () => {
    if (!id || !held?.length) return;
    settings().then(config => Promise.allSettled([apiFor(tab.id, config, '/extension/run', {method: 'POST', body: JSON.stringify({update: id, held})}),
      ...(usesApp(config) ? [apiFor(tab.id, config, '/extension/answer-chain', {method: 'POST', body: JSON.stringify({url: job, pageUrl: tab.url, private: hidden, held: held.filter(each => typeof each.accepted !== 'boolean')})})] : [])])).catch(() => {});
  };
}
