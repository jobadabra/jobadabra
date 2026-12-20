// Ready to send by itself (owner, 18 Oct 2026: "before I turn off the laptop"; he chose "on change + at shutdown"): tonight's finished jobs go to
// the server whenever their list changes (checked every few minutes and when the screen locks), and once more when the app quits, the Mac sleeps
// or shuts down, so the night runs with the laptop off. Never after tonight's fill time, never over a night already started (Fill now), only on
// the owner's install. Wired in lib/ready-handlers.js. Guard: test/unit/ready-fill/ready-auto.test.js.
import {nightOf} from './ready-batch.js';
import {askedBy} from './quit-asker.js';

export const CHECK_EVERY_MS = 5 * 60 * 1000;
const QUIT_WAIT_MS = 15000;   // a quit waits at most this long for the last send
// Why (17 Dec 2026, repeated refusals): transient failures wait an hour. A 413 is checked against the latest payload sizes in ready-site.js instead.
export const FAILED_WAIT_MS = 60 * 60 * 1000;
// Why (17 Dec 2026, coordinator 27 on the owner's app.log: "sent by itself (every few minutes)" refused 52 times, 13:28-17:55, "Full automation from the cloud is not available
// yet"): the site's 404 (its switch is off) is an answer for good, not a busy moment. A 402 (Pro only, or a credit used up, lib/ready-site.js) can change within a run: it keeps the hourly wait. Since QA #19 (18 Dec 2026) an answer
// for good holds on every check (the Mac leaving too) and across restarts of this version, for REFUSED_HOLD_MS at most; then the site is asked again, with no CV (review of #4878).
export const LASTING = new Set([404]);
/** How long a refusal for good holds before the site is asked again (no CV): a day, so a cause that went away (a switch on, the owner's secrets re-set) does not wait for a release. */
export const REFUSED_HOLD_MS = 24 * 60 * 60 * 1000;

// Why (QA #19, 18 Dec 2026, the owner's 0.9.65 log: the same 9-job send refused at every app start of each build): a refusal for good is kept in the settings with the app
// version, so a restart does not send the same CVs again; a new version asks once more. Before any CV leaves, the site is asked whether it knows this install as the owner's.
// deps: {storage, eligible() -> bool, tonight() -> [job] (the cached list: never a fresh read), sendNow(list) -> {ok, queued}, isOwner() -> true, false or null when the site did not answer (lib/ready-site.js ownerKnown, no CV),
// version() -> the app's version, now() -> Date, log(message, extra)}.
// Why (coordinator 27, 18 Dec 2026, app.log): sendNow() with no list read every job afresh through the engine (56 s) and a quit cut it off ("Could not read the job list"): it now gets the list checked;
// and (QA #19, 18 Dec 2026) isOwner and version: the site is asked before any CV leaves, and a refusal for good holds for this app version.
// -> {check(why): sends when tonight's list differs from the one last sent, one at a time, never throws; record(codes, result): a send made by hand}.
export function createAutoSend({storage, eligible, tonight, sendNow, isOwner = async () => true, version = () => '', now = () => new Date(), log = () => {}}) {
  let running = null;
  let failed = null;   // the list last refused, when, and whether for good: the timer waits FAILED_WAIT_MS (or, for good, REFUSED_HOLD_MS on every check) before sending again
  const ready = () => storage.settings().ready || {};
  // A send made by hand (Fill tonight): recorded, so the next check knows it is up to date and does not send it again.
  const keepRefused = (at, error) => storage.saveSettings({ready: {...ready(), refused: {version: version(), at: at.toISOString(), error: String(error || '').slice(0, 200)}}});
  const record = (codes, result, at = now()) => {
    if (result?.ok) storage.saveSettings({ready: {...ready(), sent: {sig: `${nightOf(at).night}:${[...codes].sort().join(',')}`, night: nightOf(at).night, count: result.queued, at: at.toISOString()}}});
  };
  async function once(why) {
    if (!eligible()) return {skipped: 'not the owner\'s own app'};
    const at = now(), {night, fillAt} = nightOf(at);
    if (at >= new Date(fillAt)) return {skipped: 'tonight\'s fill time has passed'};
    if (ready().ranNight === night) return {skipped: 'tonight\'s night already started'};
    const kept = ready().refused, holds = since => at - since < REFUSED_HOLD_MS;
    if ((failed?.lasting && holds(failed.at)) || (kept?.version === version() && holds(Date.parse(kept.at)))) return {skipped: 'refused for good'};   // any list, any moment: for this version, a day at most
    const list = [...(await tonight())], codes = list.map(job => job.code).sort();
    if (!codes.length) return {skipped: 'no finished job'};
    const sig = `${night}:${codes.join(',')}`;
    if (ready().sent?.sig === sig) return {skipped: 'up to date'};
    if (failed?.sig === sig && !failed.size && at - failed.at < FAILED_WAIT_MS && why === 'every few minutes') return {skipped: 'refused a moment ago'};
    const known = await isOwner();
    if (known === null) { log(`not sent (${why})`, {jobs: codes.length, error: 'our site did not answer'}); return {skipped: 'the site did not answer'}; }
    if (!known) {
      keepRefused(at, 'not the owner\'s install');
      log(`refused before sending (${why})`, {jobs: codes.length, error: 'Our site does not know this install as the owner\'s: nothing was sent.'});
      return {skipped: 'not the owner\'s install'};
    }
    log(`sending by itself (${why})`, {jobs: codes.length});
    const result = await sendNow(list);
    record(codes, result, at);
    failed = result?.ok ? null : {sig, at, lasting: LASTING.has(result?.status), size: result?.status === 413};
    if (failed?.lasting) keepRefused(at, result?.error);
    log(`${result?.ok ? 'accepted' : 'refused'} (${why})`, {ok: !!result?.ok, jobs: codes.length, queued: result?.ok ? result.queued : undefined, error: result?.ok ? undefined : result?.error});
    return result;
  }
  const check = why => {
    running ||= once(why).catch(error => { log(`could not send (${why})`, {error: error.message}); return {ok: false, error: error.message}; }).finally(() => { running = null; });
    return running;
  };
  return {check, record};
}

// Electron's hooks: a timer, the screen lock, sleep, shutdown and the app's quit. app and powerMonitor come from main; absent (tests): nothing starts.
// `check(why, leaving)`: leaving is true when the Mac is about to go away (lock, sleep, shutdown, quit): what also hands the Full automation items to the cloud (lib/cloud-auto.js), never the timer.
export function startAutoSend(check, {app, powerMonitor, every = CHECK_EVERY_MS, quitWait = QUIT_WAIT_MS} = {}) {
  if (!app || !powerMonitor) return () => {};
  const timer = setInterval(() => check('every few minutes'), every), first = setTimeout(() => check('app start'), 60000);
  timer.unref?.(); first.unref?.();
  powerMonitor.on('lock-screen', () => check('screen locked', true));
  powerMonitor.on('suspend', () => check('the Mac sleeps', true));
  powerMonitor.on('shutdown', event => { event.preventDefault?.(); withLimit(check('the Mac shuts down', true), quitWait).then(() => app.quit()); });
  let lastDone = false;
  app.on('before-quit', event => {
    if (lastDone || event.defaultPrevented) return;   // the app's own quit check asked first: its next quit comes back here
    event.preventDefault();
    // Why (14 Dec 2026, live test; 19 Dec, update recovery): wait one turn for Electron to finish dropping this quit, then continue the same accepted quit without losing its installer evidence.
    withLimit(check('the app quits', true), quitWait).then(() => setImmediate(() => { lastDone = true; askedBy('the quit under way'); app.quit(); }));
  });
  return () => { clearInterval(timer); clearTimeout(first); };
}

const withLimit = (promise, ms) => Promise.race([promise, new Promise(resolve => setTimeout(resolve, ms))]);
