// A tailored CV that never reached its job is added when the job's files are next opened (GitHub #5508).
// Why (31 Dec 2026, Sentry APP-7M): on Windows a job title with | ? " < > * made the write fail, so the CV stayed on the computer and the job did not list it.
// It only ever adds, and once: a job with any PDF or Word file that is not known to be its cover letter is left as it is, so nothing the person put there is replaced or doubled,
// and a job that has had a CV is not given it again, so one they removed stays removed (owner's coordinator, 31 Dec 2026).
import * as cvlib from './cv.js';
import {hasHadCv, jobCvName, noteHadCv} from './cv-job-name.js';
import * as jobLetter from './job-letter.js';
import {log as appLog} from './log.js';
import * as notionGate from './notion-gate.js';
import * as engine from './store/engine.js';
import {attachToJob, jobFiles} from './store/files.js';

const DOCUMENT = /\.(pdf|docx?|odt|rtf|pages)$/i, DOCUMENT_TYPE = /pdf|msword|wordprocessingml|opendocument\.text|rtf/i;
const running = new Map();   // appId -> the catch-up under way: two readers of one job's files add it once

/** The one tailored CV made for exactly this address; of several, the newest when its date says so; else null. */
function recordFor(storage, url) {
  const found = cvlib.tailoredCvs(storage).filter(record => record.job.url === url)
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  if (found.length < 2) return found[0] || null;
  return found[1].createdAt && found[0].createdAt > found[1].createdAt ? found[0] : null;
}

/** True when the job already holds a document that may be a CV: every PDF or Word file, except the cover letters made for this address. */
function hasDocument(storage, url, files) {
  const letters = new Set(cvlib.tailoredCvs(storage).filter(record => record.job.url === url)
    .map(record => jobLetter.load(storage, record.job.code)).filter(Boolean).map(letter => jobLetter.finalName(storage, letter)));
  return files.some(file => (DOCUMENT.test(file.name) || DOCUMENT_TYPE.test(file.type)) && !letters.has(file.name));
}

/** Adds the job's missing tailored CV. `files`: what the job was just seen to hold. -> true when the list should be read again. Never throws. */
export function addMissingCv(storage, appId, url, files, {call = engine.call} = {}) {
  const made = appId && url && !notionGate.notionInUse(storage) ? recordFor(storage, url) : null;
  if (!made || hasHadCv(cvlib.pdfPath(storage, made.job.code))) return Promise.resolve(false);
  if (hasDocument(storage, url, files)) {
    if (files.some(file => file.name.startsWith('CV · '))) noteHadCv(cvlib.pdfPath(storage, made.job.code));   // only ours: after the person's own file goes, the job still gets its tailored CV
    return Promise.resolve(false);
  }
  if (!running.has(appId)) {
    running.set(appId, (async () => {
      const record = recordFor(storage, url);
      if (!record || hasDocument(storage, url, await jobFiles(storage, appId, {call}))) return true;   // added since `files` was read: read them again
      const added = await attachToJob(storage, url, cvlib.pdfPath(storage, record.job.code), {name: jobCvName(record.job), call});
      if (added) noteHadCv(cvlib.pdfPath(storage, record.job.code));
      if (added) appLog('cv', 'a tailored CV the job did not have was added to it', {code: record.job.code});
      return added;
    })().catch(error => { appLog('cv', 'the missing tailored CV was not added to the job', {error: error.message}); return false; })
      .finally(() => running.delete(appId)));
  }
  return running.get(appId);
}
