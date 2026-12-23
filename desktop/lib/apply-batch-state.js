// The Apply batch while it prepares in the background (owner, 16 Dec 2026: "can [this] also go in the background?"; the card approved on its pictures): one batch at a time,
// its real step sent to the window ('applyBatch' {state, step, at, total, job, since, asked, kept, left, error}), Stop, a deadline on every slow step, and the first answer
// that the AI cannot go on (no credit, a refused key) stops the whole batch at once instead of asking that AI again for every job.
// Why (16 Dec 2026, the owner's batch): a tailor waited on Gemini with no word for minutes after its kits had already been told "no credit" (a call may wait 10 min, 3 times).
// Invariants: a stopped batch queues and opens nothing (lib/apply.js start reads `signal`); a step past its deadline stops the batch, never a hang; the window learns every change.
// Guard: test/unit/main/apply-batch-state.test.js.

import {readsChanged} from './shared-read.js';

let atWork = false;
/** Whether a batch is being prepared now (lib/learned-told.js waits for it). */
export const preparing = () => atWork;

export const DEADLINES = {kit: 4 * 60_000, tailor: 4 * 60_000};   // one job's kit (draft and form read), one tailored CV: about a minute each, so 4 is far past any normal step
// The AI's own "cannot go on" answer: the engine's AiLimit (no credit, quota, a refused key). Its class name travels in the error text of a kit run and on a JS adapter's error.
const finalAi = error => error?.final === true || /\bAiLimit\b/.test(String(error?.message || error || ''));   // words-ok: our own exception class name (lib/ai/contract.js, src/ai/providers/contract.py), not words of a page
const clean = error => String(error?.message || error || '').replace(/^.*?\bAi(Limit|Unavailable|Error):\s*/, '').slice(0, 300);   // words-ok: the same class names, cut from the front of the AI's own message

/**
 * deps: {toWindow, now, setTimer, clearTimer, open, keep}. open: the batch that was preparing when the app last closed ({asked, since}) or null; keep(open | null): remembers it
 * (its own file, lib/apply-handlers.js) while a batch prepares, so the next start says it ended with the app (state 'ended', the card's Start again). -> {begin(asked), stop(), current(), forget()}.
 * Why (17 Dec 2026, the owner's app quit mid-batch on 16 Dec and nothing said so afterwards).
 */
export function createBatchState({toWindow = () => {}, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout, open = null, keep = () => {}} = {}) {
  let batch = null, ended = open?.asked ? {state: 'ended', asked: open.asked, since: open.since || 0} : null;
  if (ended) keep(null);   // said once: the next start no longer finds it
  const send = () => { atWork = batch?.state.state === 'preparing'; toWindow('applyBatch', batch ? {...batch.state} : ended); };
  const done = () => keep(null);
  return {
    current: () => batch?.state || ended,
    /** The card of a batch that ended with the app goes (its Start again opened the Apply dialog). */
    forget() { if (!ended) return false; ended = null; if (!batch) send(); return true; },
    /** The person's Stop (the card's button): the batch ends before its next step, nothing queued. */
    stop() { if (!batch) return false; batch.controller.abort(); batch.state = {...batch.state, state: 'stopped', error: '', byYou: true}; done(); send(); return true; },
    recovery(recovered) {
      if (!batch?.state.aiStop || batch.state.byYou || batch.state.recovered === recovered) return;
      batch.state = {...batch.state, recovered};
      send();
    },
    /** A new batch of `asked` jobs in apply mode `mode` ('check', 'fill', 'auto'; its start toast names it). -> {signal, step(name, at, total, job), left(why, count), limited(error), within(kind, work), end()}. */
    begin(asked, mode = '', {jobCodes, tailorFirst} = {}) {
      const began = now(), controller = new AbortController(), state = {state: 'preparing', asked, mode, jobCodes: jobCodes?.slice(), tailorFirst: !!tailorFirst, leftJobs: [], kept: asked, count: asked, left: {}, step: 'list', at: 0, total: 0, job: '', began, since: began};
      const own = {controller, state};
      batch = own;
      ended = null;
      keep({asked, since: state.since});
      send();
      const mine = () => batch === own;
      const ctx = {
        signal: controller.signal,
        step(name, at = 0, total = 0, job = '') { if (!mine() || controller.signal.aborted) return; own.state = {...own.state, step: name, at, total, job, since: now()}; batch.state = own.state; send(); },
        /** `count` jobs dropped for `why` ('closed', 'ineligible', 'failed'): the card says why fewer went on. */
        left(why, count = 1, item = null) {
          if (!mine()) return;
          const {title, company, reason} = item || {};
          const credit = /no credit|quota|credit balance|insufficient.credit/i.test(reason || (item ? own.state.error : ''));
          const stopped = reason === 'Stopped' && own.state.aiStop;
          const cause = why === 'failed' && (credit || (stopped && /credit|quota/i.test(own.state.error))) ? 'credits' : why;
          const leftJobs = item ? [...own.state.leftJobs, {title, company, why: cause, count: item.count || 1}] : own.state.leftJobs;
          const left = {...own.state.left, [why]: (own.state.left[why] || 0) + count}; own.state = {...own.state, left, leftJobs, kept: Math.max(0, own.state.kept - count)}; batch.state = own.state; send(); },
        // The draft loop breaks on the first limit. Its report includes the remaining slots, even for jobs never attempted.
        finishOutcomes(outcomes) {
          if (!mine()) return;
          for (const item of outcomes) {
            if (['ineligible', 'failed', 'not-started'].includes(item.status)) ctx.left(item.status === 'ineligible' ? 'ineligible' : 'failed', 1, item);
          }
          const {step, at, total, aiStop, kept, error} = own.state;
          if (aiStop && step === 'kit' && at && total > at && /credit|quota/i.test(error)) {
            const remaining = Math.min(kept, total - at);
            if (remaining) ctx.left('failed', remaining, {reason: error, count: remaining});
          }
        },
        /** An error from a step: the AI's "cannot go on" stops the batch. -> true when it did. */
        limited(error) {
          if (!finalAi(error) || !mine()) return false;
          controller.abort();
          own.state = {...own.state, state: 'stopped', stoppedAt: now(), aiStop: true, recovered: false, error: clean(error)};
          batch.state = own.state;
          done();
          send();
          return true;
        },
        /** `work()` with its deadline: past it, the step fails with its own words and the batch stops, so a call still waiting never overlaps the next job's
         *  (review of #4807: a race does not cancel the call); a stopped batch does not start it. The late call itself is left to end on its own, on purpose: it only saves
         *  its own job's kit or CV, which is kept (the card says so), and a stopped batch queues and opens nothing. Cancelling it needs a signal through lib/ai/*: a follow-up there. */
        within(kind, work) {
          if (controller.signal.aborted) return Promise.resolve({ok: false, stopped: true, error: 'Stopped'});
          const ms = DEADLINES[kind] || DEADLINES.kit;
          let timer;
          const late = new Promise(resolve => { timer = setTimer(() => {
            const error = `No answer from the AI in ${Math.round(ms / 60_000)} minutes`;
            if (mine()) { controller.abort(); own.state = {...own.state, state: 'stopped', error}; batch.state = own.state; done(); send(); }
            resolve({ok: false, late: true, error});
          }, ms); });
          return Promise.race([Promise.resolve().then(work), late]).finally(() => clearTimer(timer));
        },
        /** The batch ended (queued, opened, refused): the card goes; a batch the AI or the person stopped keeps its card until the next one. */
        end() { if (mine()) done(); if (mine() && own.state.state !== 'stopped') { batch = null; send(); } },
      };
      return ctx;
    },
  };
}

export const WATCH_MS = 5 * 60_000;   // how often a batch still under way says its step in the log
/** A batch's answer in a few numbers for the log: never a job's title or the AI's words, only counts and codes. */
const ending = result => {
  const counts = {};
  for (const item of result?.outcomes || []) counts[item.status] = (counts[item.status] || 0) + 1;
  return {ok: !!result?.ok, ...(result?.check ? {heldForCheck: result.check.jobs?.length || 0} : {}), ...(result?.sessions ? {queued: result.sessions.length} : {}), ...(result?.stopped ? {stopped: true} : {}), outcomes: counts};
};
/**
 * What a batch run hands lib/apply.js start: `kit` and `tailor` (each with its deadline and the AI stop), `report` (the dialog's line, and the card's step), `signal`,
 * `log`: the app log (start, each step, every WATCH_MS while under way, the end), and `run(work)`: the whole start, after which the card says why fewer went on and goes, also when the start throws (review of #4807: it stayed on "preparing"). `ctx` null (a scheduled run, a refused start): the same calls with no card, no deadline and no stop.
 */
export function batchHooks(ctx, {toWindow = () => {}, kit, tailor = null, log = () => {}, setTimer = setInterval, clearTimer = clearInterval, now = () => Date.now()}) {
  const step = (kind, work) => job => (ctx ? ctx.within(kind, () => work(job)) : work(job)).then(done => {
    if (done && !done.ok) ctx?.limited(done.final ? {final: true, message: done.error} : done.error);
    return done;
  });
  let at = {step: 'list', at: 0, total: 0}, since = now();   // the batch's last step, for the log
  return {
    kit: step('kit', kit),
    tailor: tailor ? step('tailor', tailor) : null,
    report: (text, info) => {
      toWindow('applyProgress', text);
      if (!info) return;
      ctx?.step(info.step, info.at, info.total, info.job);
      at = {step: info.step, at: info.at || 0, total: info.total || 0}; since = now();
      log('apply', 'batch step', at);
    },
    signal: ctx?.signal || null,
    // Why (17 Dec 2026, the owner's 10-job batch "stuck" for 20 min with no log line after its list read; it had been held for his check): the log says when a batch starts,
    // every WATCH_MS which step it is still on, and how it ended (held for the check, queued, stopped, refused), so a silent batch names its step.
    async run(work) {
      let result;
      log('apply', 'batch started', {card: !!ctx});
      // Why (21 Dec 2026, apply-3of8 and apply-6of8 of run 50709809629): a job written outside the app (the engine, the extension, Always on) after a list read began was missing
      // from the list Start joined (shared-read.js); the person's press reads the list fresh.
      readsChanged();
      const watch = setTimer(() => log('apply', 'batch still under way', {...at, minutes: Math.round((now() - since) / 60_000)}), WATCH_MS);
      try { result = await work(); } catch (error) { log('apply', 'batch failed', {error: String(error?.message || error).slice(0, 160)}); throw error; } finally {
        clearTimer(watch);
        ctx?.finishOutcomes(result?.outcomes || []);
        ctx?.end();
      }
      log('apply', 'batch ended', ending(result));
      return result;
    },
  };
}
