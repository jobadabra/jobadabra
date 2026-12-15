// The moments a dialog offers Always on (spec docs/superpowers/specs/2026-11-02-always-on-moments-design.md): two: the first search that found jobs
// (owner, 13 Dec 2026, asked via AskUserQuestion: "Ask after first search (Recommended)"), and a scheduled check that did not run because this Mac was asleep or off.
// The app notes it when it starts or wakes (before the catch-up search), the window asks next() and shows the dialog once. Guard: test/unit/renderer/always-on-moments.test.js.
// The state of "shown" lives in settings.hostedSearch.moments, next to `skipped` (one owner; lib/hosted-search.js keeps the rest of that object).
import {nextAt} from './schedule.js';

/** The moments the window may say it showed. */
export const MOMENTS = Object.freeze(['first', 'missed', 'update']);

// Why (2 Nov 2026): the schedule ticks every 10 minutes and announces a search a minute ahead (lib/schedule.js), so a Mac that was awake with the app open starts it within ~11 minutes; later than 30 means it was not running.
export const MISSED_GRACE_MS = 30 * 60 * 1000;

/** When this Mac's own scheduled search was due and did not start in time: {at: ms}, or null (not due, in setup, GitHub Always on runs it, searches only when asked). */
export function missedCheck(settings, now = Date.now()) {
  const due = nextAt(settings);
  return due != null && now - due > MISSED_GRACE_MS ? {at: due} : null;
}

/**
 * -> {note(now), searched(info), next(), shown(moment, now)}. `searched` takes what lib/search-report.js searchDone says: only the install's first search that was not stopped is kept (`moments.firstDue`, its end), so a person who
 * searched before this question existed is never asked; the window shows it only when there are jobs. Invariants: a moment opens at most once for the install (`moments[name]` is set when it opens and never cleared, not even by Turn off or a delete);
 * never while Always on is on, nor when `available()` is false (no in-house key and none to get: the site is switched off for this run); a check is not noted while a search runs (`busy()`: `lastSearchAt` is written when a search ENDS, so a search that started on time and is still going would look missed; Gitar on #3006, 2 Nov 2026); a check noted stays offered until shown, whether or not the catch-up search made it up.
 */
export function createMoments(storage, {available = () => true, busy = () => false} = {}) {
  let missed = null;
  const mine = () => storage.settings().hostedSearch || {};
  // An install still in setup when the app starts is new: the update question is for installs set up before this version only, and the first search asks a new one.
  const start = mine();
  if (!storage.settings().setupDone && !start.moments?.update) storage.saveSettings({hostedSearch: {...start, moments: {...start.moments, update: 'new install'}}});
  return {
    note(now = Date.now()) { if (busy()) return; const found = missedCheck(storage.settings(), now); if (found && !missed) missed = found; },
    searched({trigger, stopped = false} = {}) {
      const state = mine();
      if (trigger !== 'first' || stopped || state.moments?.first) return;
      storage.saveSettings({hostedSearch: {...state, moments: {...state.moments, firstDue: storage.settings().lastSearchAt || new Date().toISOString()}}});
    },
    next() {
      const {on, skipped, moments = {}} = mine();
      if (on || !available()) return null;
      // Why (15 Dec 2026, owner via AskUserQuestion: "Pop-up after first search"): never to someone who said no already (Skip, or turned it off).
      if (moments.firstDue && !moments.first && !skipped) return {moment: 'first', latest: moments.firstDue === storage.settings().lastSearchAt};
      if (missed && !moments.missed) return {moment: 'missed', at: new Date(missed.at).toISOString()};
      // Why (15 Dec 2026, owner: "popup to be enabled on app update, for old installs", asked via AskUserQuestion: "Yes, once (Recommended)"): an install set up before this version
      // is asked once. Never after a Skip or a Turn off (`skipped`), and never for a new install (marked above when the app starts during its setup).
      if (!skipped && !moments.update && storage.settings().setupDone) return {moment: 'update'};
      return null;
    },
    shown(moment, now = Date.now()) {
      const state = mine();
      storage.saveSettings({hostedSearch: {...state, moments: {...state.moments, [moment]: new Date(now).toISOString()}}});
    },
  };
}
