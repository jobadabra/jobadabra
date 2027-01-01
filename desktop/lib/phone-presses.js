// What a press on the person's iPhone does here: Save, its undo, Dismiss, and nothing else. The computer decides; the phone only asks (lib/phone-link.js checks who asks).
// Owner, 24 Dec 2026: the approved phone screens. Coordinator 27, the same day: "nothing on the phone may start, fill or send an application"; an unsave changes nothing once a kit, answers or an application exist.
// Invariants: only a job that is in Jobs now, still to be decided; an application under way is never closed or changed from the phone; a store that does not answer means "later", never "done". Guard: test/unit/main/phone-presses.test.js.
import * as pipeline from './pipeline.js';
import {dropServed} from './server-env.js';
import {underWay} from './under-way.js';
import {recall} from './view-cache.js';

const OPEN = ['unreviewed', 'saved'];
/** -> act(what, code): 'done' | 'kept' (left as it is) | 'later' (nothing is known or written yet: asked again at the next look). */
export function pressesFor(storage, {read = () => recall(storage, 'jobs')?.result?.jobs, write = pipeline, started = job => underWay(storage, job), dropped = dropServed} = {}) {
  /** Every copy of the posting, as the row on Jobs does (renderer/pages/jobs-copies.js). */
  const each = async (job, run) => {
    for (const url of job.copies?.length ? job.copies : [job.url]) { const done = await run(url); if (done?.ok !== true) return done?.kept || /in process/.test(done?.error || '') ? 'kept' : 'later'; }
    return 'done';
  };
  return async (what, code) => {
    const jobs = read();
    if (!jobs) return 'later';
    const job = jobs.find(one => one.code === code);
    if (!job || !OPEN.includes(job.status)) return 'kept';   // gone or decided meanwhile: the newer decision stays
    if (what === 'save') return job.status === 'saved' ? 'done' : each(job, url => write.setStatus(storage, url, 'saved', {by: 'you'}));
    if (what === 'unsave' && job.status !== 'saved') return 'done';
    if (!['unsave', 'dismiss'].includes(what) || await started(job).catch(() => true)) return 'kept';
    if (what === 'unsave') return each(job, url => write.unsave(storage, url, {by: 'you'}));
    return each(job, async url => { const done = await write.setStatus(storage, url, 'dismissed', {by: 'you'}); if (done?.ok) dropped(url); return done; });
  };
}
