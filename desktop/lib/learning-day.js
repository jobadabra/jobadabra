// The records What we learned holds today, by state, and the one log line a day with the learning numbers (lib/learning-counts.js holds the per-form ones).
// Its own file: it reads the store, which a fill's server side must not import back.
// Invariants: numbers and fixed words only, on this computer; a page that cannot be read is said, never counted as 0.
// Guard: test/unit/main/learning-counts.test.js.
import {answerChainsFor, offersOf} from './answer-chain.js';
import {formCounts} from './learning-counts.js';
import {learningsOf} from './learnings.js';
import {log} from './log.js';
import {openStore} from './store/index.js';

/** Pure: the answers page's outline -> how many records it holds by state, and how many questions are open. */
export function heldIn(outline) {
  const all = learningsOf(outline), of = state => all.filter(each => each.answer && (each.item.state || '') === state).length;
  return {records_confirmed: of(''), records_new: of('new'), records_guess: of('guess'), records_conflict: of('conflict'), asks_open: all.filter(each => !each.answer && !each.item.optional).length};
}
/** The records held now ({records_…, asks_open}). Throws when the page cannot be read. */
export const recordsHeld = async (storage, {fetcher} = {}) => heldIn(await openStore(storage, {fetcher}).page('answers').outline());

const sum = (into, from) => { for (const [name, n] of Object.entries(from)) { if (typeof n === 'number') into[name] = (into[name] || 0) + n; else into[name] = sum(into[name] || {}, n); } return into; };
/** Once a UTC day, one log line: the last 30 days' forms summed, what became of the proposals by kind, and the records held. Never throws. */
export async function logDay(storage, {fetcher, now = Date.now()} = {}) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (storage.settings().learningCountsDay === day) return false;
  storage.saveSettings({learningCountsDay: day});
  try {
    const jobs = answerChainsFor(storage).list().filter(each => Object.keys(each.fields).length);
    log('learning', `the last 30 days: ${jobs.length} form(s)`, {...jobs.reduce((all, each) => sum(all, formCounts(storage, each.jobUrl) || {}), {}), proposals: jobs.reduce((all, each) => sum(all, offersOf(each)), {}), ...await recordsHeld(storage, {fetcher})});
  } catch (error) { log('learning', 'the counts could not be made', {error: String(error?.message || error).slice(0, 200)}); }
  return true;
}

/** Starts the daily line: a minute after the app start, then looked at every 6 hours. Not in the demo. */
export function startDailyCounts(storage, {demo = false} = {}) {
  if (demo) return;
  setTimeout(() => logDay(storage), 60000);
  setInterval(() => logDay(storage), 6 * 3600 * 1000);
}
