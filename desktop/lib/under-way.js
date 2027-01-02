// Whether an application of a job is under way or sent: the one question asked before the form check moves a job whose posting is gone to Closed (lib/apply-readiness.js).
// Why (13 Dec 2026): a form already filled ("Ready to submit") can still be sent, or is the person's record of what was sent; only its stage may say what became of it.
// Cautious on purpose: anything that ever started counts, so a job is left as it is rather than hidden. Guard: test/unit/main/under-way.test.js.
import * as terminals from './terminals.js';
import * as readySite from './ready-site.js';
import * as engine from './store/engine.js';
import {BACKGROUND_SECTION} from './background-apply-store.js';

/** `over(url, text)`: whether the run kept as `text` ended with nothing sent, so it no longer counts (only the iPhone's Apply says so, lib/phone-apply.js). `job` = {url, code}. -> true for a session of it (open, ended or sent), a run the hidden browser or our servers hold for it, or a form the night filled that nobody sent or deleted. A store that does not answer throws: the caller takes that as under way. */
export async function underWay(storage, job, {sessions = terminals, call = engine.call, night = readySite.status, over = async () => false} = {}) {
  if (sessions.byUrl(job.url)) return true;
  const app = await call(storage, 'applications', 'get', {url: job.url});
  const run = app?.id ? await call(storage, 'applications', 'section', {app_id: app.id, name: BACKGROUND_SECTION}) : '';
  if (run && !await over(job.url, run)) return true;
  const rows = await night(storage);   // not ok: this install has no night (only the owner's does)
  return (rows.ok ? rows.jobs || [] : []).some(row => row.job === job.code && !row.cleared_at && !row.submitted_at);
}
