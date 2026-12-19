// A Stop on many hidden-browser applications at once (the app's Stop, the extension's, Chrome's Cancel): their pages stop first, then each is handed to the person in the store.
// Why (19 Dec 2026, the owner's log): a stopped job was only marked; it was handed over at a later poll, 88 s on, and its page was still being filled after that.
import {notRunning} from './background-browser.js';
import {log as appLog} from './log.js';

/** `ids`: the sessions just marked stopped. `itemFor(id)`: the hidden application's record, or null for a form in the person's own browser, which is not ours to hold. -> how many were handed over. */
export async function stopBackground(ids, {itemFor, browser, stopOne, log = appLog}) {
  const items = ids.map(itemFor).filter(Boolean).map(item => ({id: item.id, by: item.stopSource || 'unknown'}));   // the source is read now: the job's next fill report may clear the mark
  if (!items.length) return 0;
  await Promise.resolve().then(() => browser().hold?.(items.map(item => item.id))).catch(error => {
    if (!notRunning(error)) log('apply', `the stopped pages could not be held now, the app's next poll does: ${error?.message || error}`, {forms: items.length});   // no hidden browser runs: no page to stop
  });
  const handed = await Promise.all(items.map(item => stopOne(item.id, item.by)));
  return handed.filter(Boolean).length;
}
