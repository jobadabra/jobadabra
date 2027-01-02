// What a scheduled search does to applications beside searching (No response after the silence, taken-down postings closed), run here once a day while our
// servers run the search: their run holds no applications and this Mac's own scheduled search stands down, so neither happened (3 Jan 2027).
// Invariants: the mail our servers read is applied first, and while any still waits nothing is called silent; a job in Applying is never closed, and until
// the window has said what Applying holds, nothing runs. The rules are the engine's own (src/ledger_store.py). Guard: test/unit/main/covered-upkeep.test.js.
import * as hostedGmail from './hosted-gmail.js';
import {log as appLog} from './log.js';
import {serversMarkSilence} from './one-place.js';

export const EVERY_MS = 24 * 60 * 60 * 1000;
let rows = null;
/** The window's Applying rows, as it draws them. */
export const applyingNow = given => { rows = given; };

/** One daily look over this account's applications. -> true when the engine ran and ended well, false when it was not due, the window had said nothing yet, or it failed (tried again a day on).
 *  Reads the mail kept on our server (`pull`), the window's Applying rows and this computer's settings; `runEngine` writes through the account's own store. */
export async function coveredUpkeep(storage, {runEngine, pull = hostedGmail.pull, theirs = serversMarkSilence, now = Date.now, log = appLog} = {}) {
  if (!rows || now() - (storage.settings().upkeepAt || 0) < EVERY_MS) return false;
  const mail = await pull(storage, {runEngine}).catch(() => ({ok: false}));
  storage.saveSettings({upkeepAt: now()});
  const busy = rows.map(row => row.url).filter(Boolean);
  const {code} = await runEngine(['src.notion.ledger', 'upkeep', ...(!theirs() && mail.ok && !mail.left ? [] : ['--no-silence'])], {JOBADABRA_BUSY: JSON.stringify(busy)});
  log('schedule', code === 0 ? 'applications looked over: silence and taken-down postings' : 'applications not looked over', {code});
  return code === 0;
}
