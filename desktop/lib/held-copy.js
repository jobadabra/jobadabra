// What becomes of our server's copy of a filled form (Always on, held forms 6/6): it is taken to this computer once the hold is over, and the site hears when its copy can go: 'kept' | 'sent' | 'cancelled' (POST /api/ready/form).
// Design: decided from what the store holds at each look (lib/cloud-runs.js), not from the buttons, so an app that closed in between, or had no network, still tells it at a later look.
// Invariants: 'kept' only after the site said the form is over there AND the page is saved here; a press nobody confirmed keeps the copy until the person answers; what the person changed here is never written over;
//   a store that cannot be read tells nothing. The site deletes by itself after its days, so a call that never arrives loses no privacy. Codes only in the log. Guard: test/unit/main/held-copy.test.js.
import {heldAnswer, nextOf} from './server-form-answer.js';

export const ASK_MS = 15 * 60 * 1000;   // the looks come every minute; one form is asked about this often, or at once when the person is back

/** Where the job of a server-filled form stands: 'sent' | 'cancelled' | 'notSent' (the person said so) | 'here' (they went on with it on this computer) | 'unsure' (a press waits for their answer) | '' (cannot be told) | 'open' (as our server left it). `state`: its record in the store, `listed`: still in Applying. Pure. */
export function endOf({state, listed, outcome = ''}, session, waits) {
  if (state?.session !== session) return listed ? '' : 'cancelled';   // off the list, and the job put back or applied to anew: nobody can come back to this form
  if (state.state === 'receipt_confirmed' || outcome === 'submitted') return 'sent';
  if (state.reason === 'cancelled') return 'cancelled';   // words-ok: our own hand-off reason id
  if (state.reason === 'not_sent') return 'notSent';   // words-ok: our own hand-off reason id
  if (state.reason === 'submission_outcome_unknown') return listed ? 'unsure' : 'sent';   // it leaves the list only by the answer "Yes, it was sent": every other answer has its own reason
  return waits.includes(state.reason) ? 'open' : 'here';
}

/** `site`: {heldFormsOn(), heldForm, heldDone, handoff}; `side`: lib/background-apply-cloud.js {servedEnd, savedHere, keepAgain}. -> {look(entry, {all}) -> the entry with what was told (`job.told`) and how long the site keeps it (`until`)}; never throws. */
export function createHeldCopies({storage, site, side, waits, now = Date.now, log = () => {}}) {
  const next = new Map(), retell = new Map();   // job code -> when it is asked about again, and when the site is told again
  const waiting = (when, job, all) => !all && (when.get(job.code) || 0) > now();
  async function tell(job, done) {
    const told = await site.heldDone(storage, job.code, done);
    if (told.ok) { log('held form: the site may delete its copy', {done}); next.delete(job.code); retell.delete(job.code); return {...job, told: done}; }
    retell.set(job.code, now() + ASK_MS);
    log('held form: the site did not hear it, told again later', {done, status: told.status || 0});
    return job;
  }
  // The hold is over and the site still has the copy: it is brought here, unless this computer's own is newer.
  async function takeHome(job, end) {
    if (end !== 'open') return side.savedHere(job);
    const page = await site.handoff(storage, job.code);
    return page.ok === true && side.keepAgain(job, page);
  }
  async function one(job, all) {
    if (job.told) return {job};
    const end = await side.servedEnd(job, waits);
    if (!end || end === 'unsure') return {job};
    if (end === 'sent' || end === 'cancelled') return {job: waiting(retell, job, all) ? job : await tell(job, end)};
    if (waiting(next, job, all)) return {job};
    next.set(job.code, now() + ASK_MS);
    const got = await site.heldForm(storage, job.code);
    if (!got.ok) return {job};
    const {form, press} = heldAnswer(got);
    if (form.held || !(form.copyUntil > now())) return {job};
    const settled = press.untold || ['send', 'here'].includes(nextOf(press));   // nothing left our server
    if (!settled) return {job, until: form.copyUntil};
    return {job: await takeHome(job, end) ? await tell(job, 'kept') : job, until: form.copyUntil};
  }
  return {
    async look(entry, {all = false} = {}) {
      if (!site.heldFormsOn?.()) return entry;
      const jobs = [];
      let until = entry.until;
      for (const job of entry.jobs) {
        const done = await one(job, all).catch(error => { log('held form: the look at its copy failed', {error: String(error?.message || error).slice(0, 120)}); return {job}; });
        jobs.push(done.job);
        if (!done.job.told && done.until) until = Math.max(until, done.until);   // not here yet: the card stays while the site keeps it
      }
      return until === entry.until && jobs.every((job, i) => job === entry.jobs[i]) ? entry : {...entry, jobs, until};
    },
  };
}
