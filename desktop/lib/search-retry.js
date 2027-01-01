// A search that crashed before it wrote any result is not the slot's search: the schedule tries it again at its next check (lib/schedule.js asks the network first), at most
// RETRIES times, so one network blip does not leave "Last refresh had problems" for hours. Why (17 Dec 2026, coordinator 27 on the owner's app.log): the 15 Dec 10:00 scheduled
// search ended after 2 s on "URLError: nodename nor servname provided" (a DNS blip right after the network check) and counted as that slot's search; nothing ran again.
// A first search (no lastSearchAt yet) always counts: the schedule starts nothing before one (schedule.js nextAt), so a retry would never come.
import {siteAnswers} from './network-up.js';

export const RETRIES = 2;

// Whether this search's own report (data/reports/last-run.json, src/daily_helpers.py; the result file has no counts) shows it read anything from outside.
function readSomething(storage, startedAt) {
  try {
    const report = JSON.parse(storage.readText('data/reports/last-run.json')), {fetched, employers} = report.funnel || {};
    return Date.parse(report.started_at) >= Date.parse(startedAt) - 60_000 && !!(report.new || report.changed || fetched || employers?.read || employers?.unchanged);
  } catch { return false; }
}

/** What a finished search writes to settings; -> true when it was a scheduled one that never got to the internet: not the slot's search, so it runs when the connection is back.
 * Why (1 Jan 2027, telemetry): 21 of 22 scheduled searches of one install ended "done" with 0 jobs while nothing could be reached. */
export async function finishSearch(storage, {trigger, code, result, startedAt}, {answers = siteAnswers, now = () => new Date().toISOString()} = {}) {
  const tries = Number(storage.settings()?.searchRetries) || 0;   // the same cap as a crash at the start: a network that only ever blocks the two hosts asked must not search for ever
  const unreached = trigger === 'schedule' && code === 0 && !readSomething(storage, startedAt) && tries < RETRIES && !await answers();
  storage.saveSettings(unreached ? {lastSearchOk: false, searchRetries: tries + 1} : searchDonePatch(storage.settings(), {code, result, startedAt, endedAt: now()}));
  return unreached;
}

/** What a finished search writes to settings. settings: the current ones; code: the engine's exit (null: stopped); result: its result file (null when it wrote none). */
export function searchDonePatch(settings, {code, result, startedAt, endedAt}) {
  const tries = Number(settings?.searchRetries) || 0;
  if (settings?.lastSearchAt && code !== 0 && code !== null && !result && tries < RETRIES) return {searchRetries: tries + 1, lastSearchOk: false};   // crashed at its start: asked again, the slot not used
  return {lastSearchAt: endedAt, lastSearchStartedAt: startedAt, lastSearchOk: code === 0, searchRetries: 0};
}
