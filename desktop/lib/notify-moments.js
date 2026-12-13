// The pop-ups for an e-mail address that waits for its confirm link (spec docs/superpowers/specs/2026-11-02-notify-moments-design.md): a reminder when the app opens, at most once a day and 6 times in all
// (owner, 13 Dec 2026: "I've seen many users forget to confirm their email" · "If they dismiss.. We come again with a popup in some time"; it was day 3 and day 10), and one when the site stopped the mail on day 14; with 2/2 also an application that waited over an hour (waited) and Full automation with nobody who can be told (lost). The moments the window itself
// detects (match, reply, recruiter: renderer/notify-detect.js) are recorded here too. Each opens once for the address; a new address starts over. The window asks (pages/notify-moment.js) and shows what it is told.
// State: `settings.notifyOffer = {emailAt, confirms, moments: {confirm, stopped, waited, lost, match, reply, recruiter: ISO}}`, written only here. Guard: test/unit/main/notify-moments.test.js.
import {toConfirm, workingChannel} from '../renderer/notify-words.js';

export const CONFIRM_TIMES = 6, CONFIRM_GAP = 20 * 60 * 60 * 1000;   // the pop-up right after the address is saved, then at most once a day, 5 more times

/**
 * -> {next(state, now, {waited}), shown(moment, now), done()}. `state` is notifyState's answer (lib/notify-channel.js); `waited` is waitingMessage.waitedFor(). next() -> {moment, ...} or null, in order:
 * waited, the address reminder (confirm, stopped), lost. Invariants: never while a channel works, never in setup, never when the site did not answer; reminders need an address and the person
 * not unsubscribed; the site's stop needs no count; waited and lost need no address
 * (they offer the way to be told); lost only for Full automation that is on AND confirmed (state.automation).
 */
export function createNotifyMoments(storage) {
  const mine = () => {
    const kept = storage.settings().notifyOffer || {};
    return kept.emailAt === (storage.settings().notifyEmailAt || '') ? kept : {};   // a new address: the record of the old one is void
  };
  function reminder(state, now, done) {
    if (!(state.email || state.join) || state.serviceOff) return null;
    if (state.unconfirmedStopped) return done.stopped ? null : {moment: 'stopped', days: 14, email: state.email};
    // Why (Gitar on #4676): the pop-up's own rule. A state it has nothing to say for (e-mails not switched on at the site yet) took the day's one pop-up slot and showed nothing.
    if (!toConfirm(state)) return null;
    const last = Date.parse(done.confirm) || 0;
    return (mine().confirms || 0) < CONFIRM_TIMES && now - last >= CONFIRM_GAP ? {moment: 'confirm', email: state.join || state.email} : null;
  }
  return {
    /** Whether any connection pop-up may show now: set up, the website answered, no channel works (never in setup: owner, 2 Nov 2026, the wizard stays AI, CV, Strategy). The window's own detections ask this too. */
    allowed: state => !!storage.settings().setupDone && !!state?.reached && !workingChannel(state),
    next(state, now = Date.now(), {waited = null} = {}) {
      if (!this.allowed(state)) return null;
      const done = mine().moments || {};
      if (waited && !done.waited) return {moment: 'waited', hours: waited.hours, count: waited.count, title: waited.title, company: waited.company};
      return reminder(state, now, done) || (state.automation && !done.lost ? {moment: 'lost'} : null);
    },
    shown(moment, now = Date.now()) {
      const kept = mine(), at = new Date(now).toISOString();
      const confirms = (kept.confirms || 0) + (moment === 'confirm' ? 1 : 0);
      storage.saveSettings({notifyOffer: {emailAt: storage.settings().notifyEmailAt || '', confirms, moments: {...kept.moments, [moment]: at}}});
    },
    /** The moments already shown for this address: {name: ISO}. */
    done: () => ({...mine().moments}),
  };
}
