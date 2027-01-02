// Whether our servers really run this person's search right now, so this Mac's own scheduled search stands down (owner, 6 Nov 2026: "Yes, one place searches").
// Why not a saved flag: the servers pause (trial over, budget, limit) or cannot be reached, and a Mac that stood down then would lose the person's searches.
// So it is asked at the moment the search is due; no answer, a pause or an error all mean "this Mac searches".
import * as hosted from './hosted-search.js';
import {log as appLog} from './log.js';

let last = null;   // the latest answer, so Activity and Runs show the servers' next search without a network call: {next, at}
/** True when our servers themselves move silent applications to "No response" for this account (`marks_silence` on the schedule's answer; no server says it yet):
 *  the one check on which this Mac stands down from that rule (lib/covered-upkeep.js), so the same change is not made twice. From the latest answer. */
export const serversMarkSilence = () => !!last?.marksSilence;
const FRESH_MS = 30 * 60 * 1000;
let said = '';   // the slot the log last said this Mac stands down for; '' while it searches itself
// Why (23 Dec 2026, A222, seen live): the Mac stood down at 08:10 and the log had no line, so a missing search could not be explained. Once per change, not at each 10-minute ask.
function say(log, next) {
  if (next === said) return;
  said = next;
  log('schedule', next ? 'our servers run the search: this Mac stands down' : 'our servers do not run the search: this Mac searches', next ? {next} : undefined);
}
/** When our servers search next (ms), from the latest answer while they run the search; null when they do not, or it is old. Why (6 Nov 2026, review): the Mac's own next time stays at its last search + 4 h, a past time, once it stands down. */
export const serversNextAt = (now = Date.now()) => (last && now - last.at < FRESH_MS && Date.parse(last.next) > 0 ? Date.parse(last.next) : null);
const HANG_MS = 4000;   // Why (6 Nov 2026): hosted-search call() has no timeout and the scheduler awaits this inside its busy lock; a hung answer must not stop Gmail and every later check (isOpen guards the same way)

/** True when Always on "on our servers" is on (or not known yet since an import) and its schedule is running (not paused). Guarded by test/unit/main/one-place-searches.test.js. */
export async function serversRunSearch(storage, {schedule = hosted.schedule, hangMs = HANG_MS, log = appLog} = {}) {
  if (!hosted.mayRun(storage)) { last = null; say(log, ''); return false; }
  let timer;
  try {
    const got = await Promise.race([schedule(storage), new Promise(resolve => { timer = setTimeout(() => resolve(null), hangMs); })]);
    const covered = got?.state === 'on';   // the site says on, paused or off (Gitar on #5547: "off" counted as running, so nobody searched)
    last = covered ? {next: got.next_run_at, at: Date.now(), marksSilence: got.marks_silence === true} : null;
    say(log, covered ? String(got.next_run_at || 'no time given') : '');
    return covered;
  } catch { last = null; say(log, ''); return false; } finally { clearTimeout(timer); }
}
