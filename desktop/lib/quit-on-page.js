// The applications a quit would really lose: sent by the person, stopped by the site's own check (a code it e-mailed, a robot check), with that page still open in the hidden browser, which closes with the app.
// Why (owner, 24 Dec 2026, asked by coordinator 27: "Yes, warn me", for a quit, an update and a restart): an exception to two rules, for these only. An application that waits for the person does not hold a quit (28 Oct 2026, lib/lifecycle.js
// fillingHidden), and an update or a restart asks nothing about the hidden browser's applications (A265, 23 Dec 2026), because the app goes on with them. This page it cannot reopen. The person can always quit anyway.
// Guard: test/unit/main/quit-on-page.test.js.
import {sentAtCheck} from './unsure-restore.js';

const LOOK_MS = 1500;   // the most a quit waits for the hidden browser's answer

/** Those of the session list `items` the store's record says so about; whether their page is still open is asked next (openOnes). Pure. */
export const atItsCheck = items => (items || []).filter(item => item && !item.outcome && !item.cancelling && sentAtCheck(item.background));

/** `pages(ids)`: the hidden browser's own word, a Set of the sessions whose page is open. -> the ids to warn about: a browser that fails or does not answer in `ms` has said nothing, so all of them. Never rejects. */
export async function openOnes(items, pages, {ms = LOOK_MS} = {}) {
  const ids = items.map(item => item.id);
  let timer;
  const said = await Promise.race([Promise.resolve().then(() => pages(ids)).catch(() => null), new Promise(resolve => { timer = setTimeout(resolve, ms, null); })]);
  clearTimeout(timer);
  return new Set(said ? ids.filter(id => said.has(id)) : ids);
}
