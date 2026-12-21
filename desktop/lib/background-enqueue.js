// Queues a batch in the hidden browser: every job's own store checks side by side, one row per job in the list's order, and Stop or Cancel all while it queues starts nothing afterwards.
// Moved out of background-apply-controller.js (21 Dec 2026, A57: 5 jobs queued one after another took 24 s, 15 store calls in a row). Guards: test/guards/safety/batch-side-by-side.test.js, test/unit/main/background-apply-controller.test.js.
import {sameJob} from '../renderer/same-job.js';
import {batchSettings, chosenWith} from './background-apply-batch.js';
import {BROWSER_MISSING, HELD, OUTCOME_STATUS, SKIPS, nothingStarted, refusedFor, skippedWords} from './background-apply-words.js';
import {isUnreadable} from './run-unreadable.js';

const STOPPED = 'Stopped';
const detailsOf = job => ({url: job.url, title: job.title || '', company: job.company || ''});
const BUSY = 'This job already has an application session open.';

/**
 * The controller's own parts: `serial` (its one turn at a time), `fullFor` (the free slots), `begin(item, state)` (a row's first state), `startBrowser()`, `wake()`, `forget(id)` (drops a kept state), `unread(row)` (a row whose saved run cannot be read).
 * -> {enqueue(jobs, mode, batch, eligibility, {signal}), queueing()}.
 */
export function createEnqueue({serial, config, browserOf, fullFor, store, terminals, dropFinished, begin, startBrowser, wake, forget, unread = () => {}, uuid, log}) {
  const live = new Set();   // the batches being queued now, or waiting for their turn
  const rowFor = (job, id) => terminals.startForm({id, url: job.url, title: job.title || '', company: job.company || '', location: job.location || '', workMode: job.workMode || ''});
  // A run queued by a batch that was stopped meanwhile: ended in the store, so no browser ever claims it. One that cannot be ended has no row either, and only a row is ever claimed.
  const endRun = async (job, id) => {
    try { await store.handoff(job.url, id, '', 'cancelled'); } catch (error) { log('apply', 'a stopped batch\'s queued job could not be ended in the store; it has no row, so nothing opens it', {session: id, error: String(error?.message || error).slice(0, 160)}); }
  };
  /** The batches being queued at this moment, for Cancel all: `stop()` ends what is not started yet; `ids()`: the rows they made, also those made after the question was asked; `urls()`: their jobs. */
  const queueing = () => { const mine = [...live]; return {stop: () => { for (const each of mine) each.stopped = true; }, ids: () => mine.flatMap(each => each.ids), urls: () => mine.flatMap(each => each.urls)}; };

  // Every job's question to the store -> [{job, old, id, answer}], or {job, busy} for one that asks nothing.
  function askAll(jobs, mode, chosen) {
    // Every job asks the store at once (the store runs 3 calls at a time and keeps each job's steps in order); rows and outcomes are made below, in the list's order.
    return jobs.map((job, at) => {
      const old = terminals.byUrl(job.url);
      // Why (7 Nov 2026, owner screenshot #3363; #3424; 21 Dec 2026, A57: looked at before any job is queued, as they are queued side by side): skip an already-open job with its reason and count, keep other jobs starting, and preserve the reason in the batch result.
      // The same address twice in one batch (fa, 21 Dec 2026): the second would find a run with no row yet, call it ended and start another, so it is said as busy before the store is asked.
      if ((old && !old.background) || jobs.slice(0, at).some(earlier => sameJob(earlier.url, job.url))) return {job, busy: true};
      const id = uuid().slice(0, 8);
      // A new id each time: the store keeps an old run (its state and session) when that run still holds something for the person, and starts a new run under this id otherwise.
      const answer = store.queue(job.url, id, mode, chosen, held => { const item = terminals.record(held); return !!item && !item.outcome; });
      return {job, old, id, answer: Promise.resolve(answer).then(state => ({state}), failed => ({failed}))};
    });
  }
  // Why (2026-10-28, owner screenshot): a job the store refuses as not eligible (its stage moved on since the list was read) is skipped and said, not a thrown error that reaches the window
  // as an IPC string; the other jobs still start. Why-changed (21 Dec 2026, A57): any other failure is that job's own too, said on its outcome; it ended the batch before, with earlier jobs queued and no browser started for them.
  // -> the words of such a failure, '' for a skip.
  function refusedJob(error, details, tally, outcomes) {
    const kind = SKIPS[error.code], reason = String(error.message || 'Could not start this application.');   // Gitar on #3409: a live Full automation job is skipped and said like a not-eligible one, never a refusal after earlier jobs of the batch were queued
    if (kind) tally[kind]++;
    outcomes.push({...details, ...(kind ? {status: OUTCOME_STATUS[error.code] || 'skipped', reason} : {status: 'failed', reason, fault: 'not-saved'})});
    return kind ? '' : reason;
  }
  // Stop, or Cancel all, came while the jobs were queued: a run this batch made ends here with its row, before any browser is asked. One the person is cancelling already ends its own way (session-handlers.js cancelOne).
  async function stopAll(enrolled, outcomes) {
    for (const {job, id, fresh} of enrolled) {
      if (!fresh || terminals.record(id)?.cancelling) continue;
      await endRun(job, id); terminals.remove(id); forget(id);
      Object.assign(outcomes.find(each => each.session === id), {status: 'not-started', reason: STOPPED});
    }
    return {ok: false, stopped: true, error: STOPPED, outcomes};
  }

  // What refuses the whole batch before any store write -> {refusal}, or {chosen}: the mode, its confirmation and the eligibility choice every item keeps.
  async function beforeStore(jobs, mode, batch, eligibility, stopped) {
    // Why (7 Nov 2026, #3424, review; 21 Dec 2026, A57: a refusal by the store is one job's own, this one is the whole batch's): a preflight refusal has no queue row; distinguish it from a failed kit so the dialog says the selected job never started; canQueue answers the same through refusedFor (fa, #3564).
    const refused = (error, extra = {}) => ({refusal: refusedFor(jobs, error, extra)});
    const configured = batchSettings(config(), mode, batch);
    const {error} = configured;
    if (error) return refused(error);
    const chosen = chosenWith(configured.chosen, eligibility);
    if (!browserOf().ready()) return refused(BROWSER_MISSING, {code: 'BACKGROUND_BROWSER_MISSING'});   // before any store write, so nothing waits on a browser that is not there
    const full = await fullFor(jobs); if (full) return refused(full, {code: 'no-room'});
    if (stopped()) return refused(STOPPED, {stopped: true});
    return {chosen};
  }

  /** One job the store refused -> the words for it (refusedJob). An unreadable run's row is the way to cancel it: one the person removed comes back. */
  function refusedOne(failed, {job, old, id}, details, tally, outcomes) {
    if (isUnreadable(failed)) unread(old || rowFor(job, id));
    return refusedJob(failed, details, tally, outcomes);
  }

  async function queueAll(jobs, mode, batch, eligibility, own, stopped) {
    const {refusal, chosen} = await beforeStore(jobs, mode, batch, eligibility, stopped);
    if (refusal) return refusal;
    const outcomes = [], enrolled = [], tally = {skipped: 0, busy: 0, live: 0, unread: 0};
    let failure = '';
    const asked = askAll(jobs, mode, chosen);
    for (const {job, old, id, busy, answer} of asked) {
      const details = detailsOf(job);
      if (busy) { tally.busy++; outcomes.push({...details, status: 'busy', reason: BUSY}); continue; }
      const {state, failed} = await answer;
      if (failed) { const words = refusedOne(failed, {job, old, id}, details, tally, outcomes); failure ||= words; continue; }
      if (stopped() && state.session === id) { await endRun(job, id); outcomes.push({...details, status: 'not-started', reason: STOPPED}); continue; }
      // Why (8 Nov 2026, owner: "Yes, build it (Recommended)"; the twin's GLOCK said "queued" while its run was open in the person's browser): the store returns a run the person
      // holds (opened in their browser, a CAPTCHA, an unknown submit) instead of a new one; it is theirs to finish, never counted as started.
      // Its card stays, or comes back when the person removed it (Gitar on #3612: else the run the store holds has no way back into Sessions).
      if (state.manualOverride) {
        if (old?.id !== state.session) { await dropFinished(old, state); begin(rowFor(job, state.session), state); }
        tally.busy++; outcomes.push({...details, status: 'busy', reason: HELD[state.reason] || HELD.other}); continue;
      }
      await dropFinished(old, state);
      const item = rowFor(job, state.session);
      begin(item, state); own.ids.push(item.id); enrolled.push({job, id: item.id, fresh: state.session === id}); outcomes.push({...details, status: 'started', reason: '', session: item.id});
    }
    if (stopped()) return stopAll(enrolled, outcomes);
    if (!enrolled.length) return {ok: false, error: failure || nothingStarted(tally), outcomes};   // nothing queued: no browser starts
    await startBrowser();
    if (stopped()) return stopAll(enrolled, outcomes);
    // Why (10 Nov 2026, hw; 21 Dec 2026, A57: once, after every job of the batch is queued): start() returns at once when the hidden browser already runs, and on a launch it hands the worker its owner after the worker's first report,
    // so a queued job was claimed only by the 30 s tab report: up to 30 s before its form opened. Test: test/unit/main/background-apply-wake.test.js.
    wake();
    const lost = outcomes.filter(each => each.status === 'failed').length;
    log('apply', 'queued owned background browser sessions', {mode, sessions: enrolled.length, ...tally, ...(lost ? {failed: lost} : {})});
    return {ok: true, mode, sessions: enrolled.map(each => each.id), outcomes, message: `${enrolled.length} application${enrolled.length === 1 ? '' : 's'} queued in the background. Review filled forms in Applying.${skippedWords(tally)}`};
  }
  /** `signal`: the batch card's Stop. */
  async function enqueue(jobs, mode, batch = null, eligibility = null, {signal = null} = {}) {
    const own = {stopped: false, ids: [], urls: jobs.map(job => job.url)};
    live.add(own);
    try { return await serial(() => queueAll(jobs, mode, batch, eligibility, own, () => own.stopped || signal?.aborted === true)); } finally { live.delete(own); }
  }
  return {enqueue, queueing};
}
