// A search that crashed before it wrote any result is not the slot's search: the schedule tries it again at its next check (lib/schedule.js asks the network first), at most
// RETRIES times, so one network blip does not leave "Last refresh had problems" for hours. Why (17 Dec 2026, coordinator 27 on the owner's app.log): the 15 Dec 10:00 scheduled
// search ended after 2 s on "URLError: nodename nor servname provided" (a DNS blip right after the network check) and counted as that slot's search; nothing ran again.
export const RETRIES = 2;

/** What a finished search writes to settings. settings: the current ones; code: the engine's exit (null: stopped); result: its result file (null when it wrote none). */
export function searchDonePatch(settings, {code, result, startedAt, endedAt}) {
  const tries = Number(settings?.searchRetries) || 0;
  if (code !== 0 && code !== null && !result && tries < RETRIES) return {searchRetries: tries + 1, lastSearchOk: false};   // crashed at its start: asked again, the slot not used
  return {lastSearchAt: endedAt, lastSearchStartedAt: startedAt, lastSearchOk: code === 0, searchRetries: 0};
}
