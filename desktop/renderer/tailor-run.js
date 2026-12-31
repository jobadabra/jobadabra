// One tailoring of a job's CV and letter from the window, whoever pressed it: the "+8 · Tailor CV" pill, the job panel's button, the ⋯ menu, "Tailor and apply" (owner, 13 Dec 2026: Tailor CV is "a very looked
// after feature. we should make sure it's very visible to the users"). Every way in shares the job's one run, so two buttons never tailor it twice; 'tailor-state' tells the list and the panel when it starts and ends.
// A leaf module: the job drawer must not import pages (import cycles). Guard: test/unit/renderer/tailor-first.test.js.
import {tailoredNow} from './score-gain.js';

const running = new Map();   // job code -> the run's promise
const tell = (job, result = null) => document.dispatchEvent(new CustomEvent('tailor-state', {detail: {code: job.code, url: job.url, result}}));

/** True while this job's CV is being tailored from this window. */
export const tailoringNow = job => !!job?.code && running.has(job.code);
/** True when the job can still get a tailored CV: it has a code to file it under, none yet, and no application sent. */
export const canTailor = job => !!job?.code && (!job.tailored || !!job.retailor) && !['applied', 'dismissed'].includes(job.status) && job.stage !== 'Closed';   // retailor: lib/cv.js staleTemplate

/** Tailors the job's CV and letter, or joins the run already going. `request`: what the person asked of it (Documents → "Tell the AI what to change"); `show` false: its review window stays closed (an application follows). -> the app's answer ({ok} or why not), never a throw. */
export function tailorRun(job, {show = true, request = {}} = {}) {
  if (running.has(job.code)) return running.get(job.code);
  const run = Promise.resolve().then(() => window.pilot.tailorCv(job.code, `${job.title} · ${job.company}`, job.url, show ? request : {...request, show: false}))
    .catch(error => ({ok: false, error: error.message})).then(answer => {
      const result = answer || {ok: false, error: ''};
      if (result.ok) tailoredNow(job, result);
      running.delete(job.code);
      tell(job, result);
      return result;
    });
  running.set(job.code, run);
  tell(job);
  return run;
}
