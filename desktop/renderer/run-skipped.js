// The line a skipped run prints (src/trial.py, the owner's words of 23 Dec 2026): the one place the app knows a run did not happen, and its words in the app's language. Pure.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';

// The engine logs English; each sentence has its twin in the app's catalogs (the same words as src/notification_catalogs, held equal by the test).
const SENTENCES = [
  ['skipSearch', /^Free trial over: this search did not run on (?<place>this computer|GitHub)\. Get Pro to continue\.$/],
  ['skipKit', /^Free trial over: the application for (?<job>.+) was not prepared\. Get Pro to continue\.$/],
  ['skipScore', /^Free trial over: jobs were not scored on (?<place>this computer|GitHub)\. Get Pro to continue\.$/],
  ['skipEmployers', /^Free trial over: no new employers were checked on (?<place>this computer|GitHub)\. Get Pro to continue\.$/],
];
const PLACES = {'this computer': 'skipPlaceComputer', GitHub: 'skipPlaceGithub'};
const JOBS = {'your top matches': 'skipTopMatches', 'this job': 'skipThisJob'};

/** A skip sentence in the app's language; any other words as they are. */
export function inAppLanguage(sentence) {
  for (const [key, pattern] of SENTENCES) {
    const {place, job} = pattern.exec(String(sentence))?.groups || {};
    if (place) return t(`helperState.${key}`, {place: t(`helperState.${PLACES[place]}`)});
    if (job) return t(`helperState.${key}`, {job: JOBS[job] ? t(`helperState.${JOBS[job]}`) : job});
  }
  return String(sentence || '');
}

/** A stored row of a skipped run (lib/run-rows.js, English), told in the app's language; any other row as it is. */
export const rowInAppLanguage = row => (row?.skipped ? {...row, skipped: inAppLanguage(row.skipped), result: inAppLanguage(row.result)} : row);

const SKIP_LINE = /^⚠️\s*(Free trial over: .+)$/;
/** The sentence saying what a run did not do, from its log lines, in the app's language; '' when it ran. */
export const skippedBy = (log = []) => inAppLanguage(log.reduceRight((found, line) => found || SKIP_LINE.exec(String(line))?.[1] || '', ''));
/** Whether a message's words are such a sentence, in either language (every toast that says "Get Pro" carries the button, pages/startup.js). */
export const isSkipWords = text => SENTENCES.some(([key, english]) => english.test(String(text))
  || new RegExp(`^${t(`helperState.${key}`, {place: '\u0000', job: '\u0000'}).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\u0000/g, '.+')}$`).test(String(text)));
