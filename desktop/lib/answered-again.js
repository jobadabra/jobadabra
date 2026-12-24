// How often a question the person answered is open again on another job's form: the number that says whether their answers are really kept.
// Why (A334, owner, 24 Dec 2026: "I answered this questions so many times"): the app counted open questions, never those that had been answered before, so nobody saw the answers being lost.
// Invariants: on this computer only; a fingerprint of the question and of the job (keyed by a random value of this install, so a short question cannot be guessed from it), a day and one fixed word, never the question, the answer or the address; the same job filled again counts nothing; the log line holds counts.
// Guard: test/guards/safety/own-answers.test.js.
import {createHmac, randomBytes} from 'node:crypto';
import {keyOf} from '../renderer/question-filter.js';
import {addressKey} from './form-address.js';
import {log as appLog} from './log.js';
import {filedAs} from './same-question.js';

const MOST = 800;
// This install's fingerprints: of a question's names (whole, and cut) and of a job's address.
function printer(storage) {
  let {answeredKey: key} = storage.settings();
  if (!key) { key = randomBytes(16).toString('hex'); storage.saveSettings({answeredKey: key}); }
  const print = text => createHmac('sha256', key).update(text).digest('hex').slice(0, 16);
  return {jobOf: url => (addressKey(url) ? print(addressKey(url)) : ''), namesOf: label => filedAs(label).map(keyOf).filter(Boolean).map(print)};
}

/** Notes that the person answered `labels` on the form of the job at `url`. `how`: where the answers went, in one fixed word ('checked', 'saved', 'job', or why it stayed). Never throws: a count is not worth an answer. */
export function noteAnswered(storage, labels, how, {url = '', now = Date.now(), log = appLog} = {}) {
  try {
    if (!labels.length) return;
    const {jobOf, namesOf} = printer(storage), kept = {...(storage.settings().answeredQuestions || {})}, at = new Date(now).toISOString().slice(0, 10);
    for (const label of labels) { const [name] = namesOf(label); if (name) { delete kept[name]; kept[name] = {at, how, job: jobOf(url)}; } }
    storage.saveSettings({answeredQuestions: Object.fromEntries(Object.entries(kept).slice(-MOST))});
  } catch (error) { log('answers', 'an answered question could not be counted', {error: String(error?.message || error).slice(0, 120)}); }
}

/** After a fill: of the questions `trace` ([{label, type, outcome}]) left open on the job at `url`, how many the person had answered on another job's form, by where that answer went. Logged when there is one. -> that number */
export function countOpenAgain(storage, trace, {url = '', log = appLog} = {}) {
  const kept = storage.settings().answeredQuestions;
  if (!kept) return 0;
  const {jobOf, namesOf} = printer(storage), here = jobOf(url), by = {};
  const open = [...new Map((trace || []).filter(row => row?.label && row.outcome !== 'filled' && row.type !== 'file').map(row => [keyOf(row.label), row])).values()];
  let again = 0;
  for (const row of open) {
    const before = namesOf(row.label).map(name => kept[name]).find(each => each && (!each.job || each.job !== here));
    if (before) { again += 1; by[before.how] = (by[before.how] || 0) + 1; }
  }
  if (again) log('answers', 'questions answered before are open again', {open: open.length, again, by});
  return again;
}
