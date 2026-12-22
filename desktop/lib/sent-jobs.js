// The applications this computer sent in the last days, as {url, at}: the Gmail check reads them to tell which job a "we received your application" email is about.
// Why (A189, owner live, 22 Dec 2026): the store keeps only the day a job was sent, and Doctolib's receipt went to a job never sent. Only the job's link and the time; kept 5 days.
// Guard: test/unit/main/sent-jobs.test.js.
import {log as appLog} from './log.js';

const KEPT_MS = 5 * 24 * 3600000, MOST = 100;

const recent = (storage, now) => (storage.settings().sentJobs || []).filter(each => now - Date.parse(each.at) < KEPT_MS);

/** Records that the application for `url` was sent now (lib/server-env.js markApplied). A job sent again keeps its latest time. Never throws: a record that cannot be saved is logged, and Applied stands. */
export function noteSent(storage, url, now = Date.now()) {
  try { storage.saveSettings({sentJobs: [...recent(storage, now).filter(each => each.url !== url), {url, at: new Date(now).toISOString()}].slice(-MOST)}); }
  catch (error) { appLog('extension', `the send was not recorded for the Gmail check: ${error.message}`); }
}

/** -> the environment the Gmail check gets (src/ai/mail_which.py sent_times); {} when nothing was sent lately. */
export function sentEnv(storage, now = Date.now()) {
  const sent = recent(storage, now);
  return sent.length ? {JOBADABRA_SENT: JSON.stringify(sent)} : {};
}
