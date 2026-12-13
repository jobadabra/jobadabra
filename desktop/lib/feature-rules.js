// When a person could use each feature, and whether they did already: the rules lib/feature-steps.js counts with, for the App usage card "Features never used" (owner, 13 Dec 2026).
// Only answers yes or no from what is on this computer; nothing read here leaves it. Apart from the tracker because these modules import the handlers that import it.
// Guard: test/unit/main/feature-steps.test.js.
import {execFileSync} from 'node:child_process';
import {tailoredCvs} from './cv.js';
import {trutoState} from './gmail-truto.js';
import * as interviews from './interviews.js';
import {read} from './keychain.js';
import {runs} from './pipeline-queue.js';
import {APPLIED} from './server-env.js';
import * as viewCache from './view-cache.js';

const HAD_INTERVIEW = new Set(['Screening', 'Interview scheduled', 'Interviewing', 'Offer']);

const jobsOf = storage => viewCache.recall(storage, 'jobs')?.result?.jobs || [];
const savedOf = storage => viewCache.recall(storage, 'interviews')?.result?.interviews || [];
const hasInterview = storage => savedOf(storage).length > 0 || interviews.drafts(storage).length > 0
  || jobsOf(storage).some(job => job.next_interview || (APPLIED.has(job.stage) && HAD_INTERVIEW.has(job.stage)));

const hasJobs = storage => jobsOf(storage).length > 0;
const always = () => true, no = () => false;
const onlySeen = (_storage, seen) => seen;   // its button shows only when there is something to open, so a person with nothing to open is not ready, never "did not find it"

/** feature -> when a person could use it, and whether they did already (from the lists, settings and files already here; `once`: asked once per start, it reads many files or the Keychain). `press`: pressing its button, or opening its screen, is using it. */
export const FEATURES = {
  record: {ready: hasInterview, before: storage => interviews.drafts(storage).some(draft => draft.file === 'recording.webm') || savedOf(storage).some(row => row.input === 'Recording')},
  review: {ready: storage => savedOf(storage).length > 0 || interviews.drafts(storage).some(draft => draft.status === 'ready'), before: storage => savedOf(storage).some(row => row.overall)},
  prep: {ready: hasInterview, before: no, press: true},   // a kit is also built with no press (lib/auto-prep.js), so one that exists says nothing about the person
  calendar: {ready: hasInterview, before: no, press: true},
  tailor: {ready: hasJobs, before: storage => tailoredCvs(storage).length > 0, once: true},   // it makes the job's cover letter too
  match: {ready: hasJobs, before: no},
  apply: {ready: hasJobs, before: storage => (storage.settings().formsFilled || 0) > 0},
  batch: {ready: hasJobs, before: no},
  import: {ready: always, before: storage => runs(storage).some(run => run.kind === 'import' && run.ok !== false)},
  questions: {ready: onlySeen, before: no},
  gmail: {ready: always, before: () => trutoState(service => read(service, {exec: execFileSync}) || '').connected, once: true},
  linkedin: {ready: always, before: storage => storage.settings().linkedinJobs?.on === true},
  extension: {ready: always, before: no},   // told by its first check-in (lib/everyday-flows.js extensionConnected), which comes at every start
  telegram: {ready: always, before: storage => !!storage.settings().telegramChatId},
  strategy: {ready: always, before: no},   // a change after setup; the first strategy is setup's own
  reports: {ready: onlySeen, before: no, press: true},
};
