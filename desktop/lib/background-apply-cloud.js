// The controller's side of the cloud hand-over (cloud browser runner cs 4/4, model A, spec docs/superpowers/specs/2026-11-08-cloud-browser-runner-design.md "cs 4/4 Design"): which Full automation items can go,
// the move of one to the cloud, and the site's outcome written back as the item's own end. The store (lib/background-apply-store.js) is the item's one owner; this only moves the Sessions record, the window and the mails with it.
// Invariants: an item sent is never acted on by the Mac again (the store refuses its claims, `ready` and `reserve`); an outcome never overwrites a receipt; a refused or failed send puts the item back where it was.
// A job with a file the person chose by hand never goes (`ownFile`): that file stays on this computer (lib/kept-files.js), so the server would send the kit's in its place (20 Dec 2026, #4984).
// Guard: test/unit/main/background-apply-cloud.test.js.
import {namedNotice, noticeName} from './fill-notice.js';
import {endOf} from './held-copy.js';
import {answersFromSnapshot, openOf} from './ready-handoff.js';
import {tellServed} from './served-told.js';
import {activityText, activityHandoff} from '../i18n/activity-notices.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {servedForm, servedTitle} from '../renderer/server-form.js';
import {jobPlace} from '../renderer/targets.js';

const RETRY = Object.freeze({ok: false, retry: true});   // take(): the store write failed, the outcome is still owed
/** Whether a page our server handed back holds anything that was filled. */
const hasAnswers = ({snapshot = {}}) => !!snapshot.files?.length || !!snapshot.fields?.some(field => field.value || field.shown || field.checked);
const BEFORE_PRESS = new Set(['queued', 'preflight', 'filling', 'ready_for_review', 'waiting_to_submit']);   // the store's states before a press (background-apply-store.js)

/**
 * deps: {store, terminals, serial, cache(item, state), closeSession(id), itemFor(session), notify, tellAway(item, note, reason), applied() -> the applied-mail sender, log, now, ownFile(url, session) -> whether the person chose a file for this job by hand}.
 * -> {candidates(), send(session), unsend(session), take(session, outcome)}, and for a scheduled run {adopt(job, config), adoptFilled(job, config), tellServed(session), tellNotTaken(job), release(job), letGo(session, reasons)}; each never throws.
 */
export function createCloudSide({store, terminals, serial, cache, closeSession, itemFor, notify, tellAway, applied, log, now, ownFile = () => false, keeper = null}) {
  const going = state => !!state && state.mode === 'auto' && !state.manualOverride && (BEFORE_PRESS.has(state.state) || state.state === 'cloud');
  // What the server told about it (renderer/server-form.js), beside the state on the record; kept with the list.
  const tell = (id, server) => { const record = server && itemFor(id); if (!record) return; record.background.server = server; terminals.report(id, {event: 'note', message: record.note}); };
  const enlist = (job, state, server) => { cache(terminals.startForm({id: job.session, url: job.url, title: job.title, company: job.company}), state); tell(job.session, server); return state; };
  return {
    /** The Full automation items the cloud may hold: every one of this run's sessions still before its press, or already sent. -> [{session, url, title, company, state}] (state: the store's own record, the item's stamp). */
    async candidates() {
      const found = [];
      for (const item of terminals.list().filter(entry => entry.background && !entry.outcome && entry.background.mode === 'auto')) {
        const state = await store.read(item.url).catch(() => null);
        if (state?.session === item.id && going(state) && (state.state === 'cloud' || !ownFile(item.url, item.id))) found.push({session: item.id, url: item.url, title: item.title, company: item.company, state});
      }
      return found;
    },
    /** Marks the item sent in the store: from here the Mac never presses it. The hidden tab stays until the site took the batch (`closeLocal`). -> the saved state, or null (cannot press any more). */
    send: session => serial(async () => {
      const item = itemFor(session);
      if (!item || ownFile(item.url, session)) return null;
      const state = await store.sendToCloud(item.url, session).catch(() => null);
      if (!state) return null;
      cache(item, state);
      return state;
    }),
    /** The site did not take it: back to where it was. */
    unsend: session => serial(async () => {
      const item = itemFor(session);
      const state = item ? await store.unsend(item.url, session).catch(() => null) : null;
      if (state) cache(item, state);
      return state;
    }),
    /** The site took it and started: the local hidden tab closes (nothing there will press it). */
    closeLocal: session => closeSession(session).catch(() => false),
    /**
     * A prepared job nobody queued here, for a scheduled run on our servers (lib/cloud-runs.js): its record is made and marked `cloud` in one turn, so the hidden browser never claims it. `job`: {session, url, title, company}.
     * -> the saved state, or null: an application is open, the person chose a file for it, the store kept another run of it, or the write failed.
     */
    adopt: (job, config) => serial(async () => {
      const no = async why => { log('apply', 'not marked for our servers', {session: job.session, why}); return null; };
      if (terminals.byUrl(job.url)) return no('open_here');
      if (ownFile(job.url, job.session)) return no('own_file');
      const mode = config.mode === 'fill' ? 'fill' : 'auto';   // a run that only fills is never recorded as one that may send
      let failed = '';
      const caught = error => { failed = String(error?.code || error?.message || error).slice(0, 80); return null; };
      // A mark left by a run nobody has any more is taken back here, as an ordinary Apply does (24 Dec 2026: a job stayed "queued" with no owner, and every later press was refused).
      const queued = await store.queue(job.url, job.session, mode, {...config, mode}, session => !!itemFor(session)).catch(caught);
      if (queued?.session !== job.session) return no(failed || 'held_by_another_run');
      const state = await store.sendToCloud(job.url, job.session, {fillOnly: mode === 'fill'}).catch(caught);
      if (state) return enlist(job, state);
      await store.handoff(job.url, job.session, '', 'cancelled').catch(caught);   // not the server's after all: no mark stays behind
      return no(failed || (queued.notSentAt ? 'not_sent_before' : queued.maxAutomation ? 'limited' : 'not_ready'));
    }),
    /**
     * A form our server filled for Ready to send: an application handed to the person, with `config.reason`; `server`: what it told; `handoff`: the filled page, kept on this computer before the item is
     * listed so its card offers Continue (`server.saved`). Only a run that fills and never presses comes here (lib/cloud-runs.js collectFilled). -> the saved state, or null.
     */
    adoptFilled: (job, config, server, handoff = null) => serial(async () => {
      if (terminals.byUrl(job.url)) return null;
      const queued = await store.queue(job.url, job.session, 'fill', {...config, mode: 'fill'}).catch(() => null);
      const state = queued?.session === job.session ? await store.handoff(job.url, job.session, '', config.reason).catch(() => null) : null;
      if (!state || state.ok === false) return null;
      const saved = !!handoff && !!keeper?.keepServed(job.session, job.url, handoff);
      // What it left open, by name (A333): only with its answers kept here, so an answer given in the drawer has a form to go into.
      const open = saved ? openOf(handoff.night, handoff.snapshot?.fields) : null;
      if (open?.length) { keeper.noteOpen?.(job.session, job.url, open); tellServed(job.session, open, {left: server.left || 0, filled: answersFromSnapshot(handoff.snapshot?.fields).length}); }
      const {empty, ...facts} = server, nothing = !saved && (empty || (!!handoff && !hasAnswers(handoff)));   // "answers are put back" is said only of answers there are
      return enlist(job, state, saved ? {...facts, saved, savedAt: keeper.savedAt?.(job.session) || 0} : {...facts, ...(nothing && config.reason === 'server_needs_you' ? {empty: true} : {})});   // words-ok: our own hand-off reason id
    }),
    /** A job the person named came back from our server: told once, by its card's own title and the job's name; the card says the rest (owner's rule: a toast is short). */
    tellServed: session => {
      const item = itemFor(session);
      if (!servedForm(item?.background)) return;
      const {title, tone} = servedTitle(item.background, !!item.background.server?.saved && !!keeper?.has(session, item.url));
      notify(title, noticeName(null, item), {view: 'sessions', session}, tone);
    },
    /** A job the person named that our server never started, or that could not be listed again: it is a plain job of the list, and they are told. */
    tellNotTaken: job => notify(t('pagesCloudConsent.oneFailed'), `${noticeName(job)}. ${t('pagesCloudConsent.openToRetry')}`, jobPlace(job), 'bad'),
    /**
     * The server gave a job back unsent: its record ends as cancelled (applying again starts afresh) and it leaves the list. One the person ended meanwhile stays theirs. -> false only when the store could not be read or written.
     * Read by its address, not from the list: a crash between the store and the list would leave the record marked `cloud`, and that job could never be applied to again.
     */
    release: job => serial(async () => {
      try {
        await store.unsend(job.url, job.session);
        const state = await store.read(job.url);
        if (state?.session !== job.session || state.manualOverride || !BEFORE_PRESS.has(state.state)) return true;
        await store.handoff(job.url, job.session, '', 'cancelled');
      } catch (error) { return store.noApplication(error); }
      if (itemFor(job.session)) terminals.remove(job.session);
      return true;
    }),
    /** A pressed application the person removed from the list meanwhile (Cancel) comes back, so its result has a place: "check whether it went through" is never lost. Not when they applied to the job again: that run is another one. */
    relist: job => serial(async () => {
      const state = itemFor(job.session) || terminals.byUrl(job.url) ? null : await store.read(job.url).catch(() => null);
      return state?.session === job.session ? enlist(job, state) : null;
    }),
    /** Whether a listed form still has its copy on this computer (30 days, lib/kept-forms.js): such a card outlives our server's copy. */
    savedServed: session => { const item = itemFor(session); return !!item?.background?.server?.saved && !!keeper?.has(session, item.url); },
    /** Where a form our server filled stands now (lib/held-copy.js endOf), '' when the store cannot say. */
    servedEnd: (job, waits) => serial(async () => {
      const item = itemFor(job.session);
      try { return endOf({state: await store.read(job.url), listed: !!item, outcome: item?.outcome}, job.session, waits); } catch (error) { return store.noApplication(error) && !item ? 'cancelled' : ''; }
    }),
    savedHere: job => !!keeper?.has(job.session, job.url),
    /** Our server's last page of a form the person did not touch here since it came: kept in place of the earlier one. What they changed here stays. -> whether this computer has the form. */
    keepAgain: (job, handoff) => serial(async () => {
      const item = itemFor(job.session), server = item?.background?.server || {}, mine = !!keeper?.has(job.session, job.url);
      if (!item) return false;
      if (mine && keeper.savedAt?.(job.session) !== server.savedAt) return true;
      if (!keeper?.keepServed(job.session, job.url, handoff)) return mine;
      tell(job.session, {...server, saved: true, savedAt: keeper.savedAt?.(job.session) || 0});
      return true;
    }),
    /** A filled form whose copy on our server is gone leaves the list, unless the person took it: then its reason is no longer one of `reasons`. */
    letGo: (session, reasons) => serial(async () => { const item = itemFor(session); if (item && !item.outcome && reasons.includes(item.background.reason)) terminals.remove(session); return true; }),
    /** 'held_press' | 'held_moved' | 'held_form' | 'held_back' (lib/background-press-events.js heldPress) for a form our server keeps open. -> the saved state, or null: not written, so nothing may be sent. */
    heldPress: (session, step) => serial(async () => {
      const item = itemFor(session), state = item ? await store.fromCloud(item.url, session, {state: step}).catch(() => null) : null;
      if (!state || state.ok === false) return null;
      cache(item, state);
      return state;
    }),
    /** One outcome of the cloud written as the item's end: a receipt (the "applied" mail and notice, as the Mac's own send), or a hand-off to the person with the reason in plain words. -> the saved state, `{ok: false, retry: true}` (the store write failed: the caller keeps the outcome and tries again), or null (not a cloud item any more: the caller drops it). */
    take: (session, outcome, server = null) => serial(async () => {
      const item = itemFor(session);
      if (!item) return null;
      // Why (#3815): the site deleted its copy when it handed the outcome over, so a failed write must not look like "no such item" (null), but a job whose Application record is gone can never be written (Gitar, same PR): that is "gone": cloud-auto drops an outcome on null and keeps it on a retry answer.
      let failed = false;
      const state = await store.fromCloud(item.url, session, outcome).catch(error => { failed = !store.noApplication(error); log('apply', 'cloud outcome not written', {error: String(error?.message || error).slice(0, 120)}); return null; });
      if (failed) return RETRY;
      if (!state || state.ok === false) return null;
      cache(item, state);
      tell(session, server);
      if (state.state === 'receipt_confirmed') {
        // Why (8 Nov 2026, owner: "an e-mail for every automation"): the cloud's send of a Full automation item is one too, and only that: the person's own Send on a form our server keeps open (mode fill, 23 Dec 2026) is not automatic. Its attempt is the site's own reservation (store.fromCloud keeps it).
        if (state.mode === 'auto') try { applied().add({id: item.id, title: item.title, company: item.company, at: now()}); } catch (error) { log('apply', `applied message not queued: ${error.message}`); }
      } else {
        notify(activityText('needsYou'), namedNotice(item, activityHandoff(state.reason, state.reason === 'submission_outcome_unknown' ? 'outcomeUnknown' : 'reviewSelf')), {view: 'sessions', session: item.id}, 'warn');
        tellAway(item, activityHandoff(state.reason, state.reason === 'submission_outcome_unknown' ? 'outcomeUnknown' : 'reviewSelf'), state.reason);
      }
      log('apply', 'cloud outcome written', {session: item.id, state: state.state, reason: state.reason || ''});
      return state;
    }),
  };
}
