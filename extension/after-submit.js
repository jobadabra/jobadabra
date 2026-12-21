// The gate on a tab's pages after its own Submit (owner, 10 Dec 2026): read by fill-flow.js consider() and background.js, decided by submit-watch.js's verdict (its `judged:` key).
import {sessionGet} from './tab-memory.js';
import {SUBMIT_WAIT_MS, parseMark} from './tab-pages.js';
import {KEY} from './tab-identity.js';

// Why (10 Dec 2026, owner, Proton on Greenhouse: "after the redirect. instead of marking the job of applied, extension popup started again to read/fill the page"): the pages after this
// tab's own Submit are that press's outcome, which the app's AI judges (askAboutOutcome), never a new page to fill nor a new job (a site's redirect to its confirmation keeps the mark).
// -> 'confirmed' (the app marked it Applied), 'judging' (the watch is still reading the outcome) or '' (fill as usual: no press, or the address names another application the app opened).
// Guard: desktop/test/journeys-submit-confirmation.js.
export async function afterOwnSubmit(tabId, url = '') {
  const {[`submit:${tabId}`]: submit, [`judged:${tabId}`]: judged, [KEY.session(tabId)]: session} = await sessionGet([`submit:${tabId}`, `judged:${tabId}`, KEY.session(tabId)]);
  const named = parseMark(url);
  if (named && session && named !== session) return '';
  if (judged) return 'confirmed';
  return submit?.at && !submit.closed && Date.now() - (submit.heldAt || submit.at) < SUBMIT_WAIT_MS ? 'judging' : '';
}
