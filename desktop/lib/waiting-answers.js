// What the person typed in a form and the AI has not placed yet: their own words, kept on this computer until the check of lib/learnings.js says where they belong.
// Why (owner, 23 Dec 2026: "before getting a new record there.. an AI should triage so that we don't get confusing/duplicate/overlapping records"): an answer the AI could not judge was written
// under the form's own words, beside the record it repeated. Now it waits here, and lib/learn-later.js asks again.
// Invariants: only the person's own typed answers; an entry leaves only when it was placed or the person typed a newer one; never in a log, a report or an upload (0600, like answer-chain.js).
// Guarded by test/unit/main/learn-later.test.js.
import fs from 'node:fs';
import {keyOf} from '../renderer/question-filter.js';
import {log} from './log.js';
import {writePrivate} from './private-file.js';

/** Asked this many times without a verdict, an answer is kept but no longer asked about: the same question would get the same silence, for money. */
export const MAX_TRIES = 5;
const fileOf = storage => (typeof storage?.path === 'function' ? storage.path('waiting-answers.json') : '');

/** The answers that wait: [{label, value, url, tries, written}], oldest first; written: the drawer put it on the page already, only its check waits. A damaged file is set aside, not written over, so one bad file never stops the learning. */
export function list(storage) {
  const file = fileOf(storage);
  if (!file || !fs.existsSync(file)) return [];
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).answers.filter(each => each.label && each.value); } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof TypeError)) throw error;
    fs.renameSync(file, `${file}.damaged`);
    log('learnings', 'the waiting answers could not be read and were set aside');
    return [];
  }
}
const save = (storage, answers) => { const file = fileOf(storage); if (file) writePrivate(file, JSON.stringify({answers})); };

/** Keeps `answers` [{label, value}] typed on the form at `url`; a question that waits already takes the newer words; `beside`: words of another form that say something else wait next to them (which came first is not known). tries: how often it was asked about before (one that comes back after a failed write). */
export function keep(storage, answers, {url = '', written = false, tries = 0, beside = false} = {}) {
  if (!answers.length) return;
  const before = list(storage), mine = new Map(answers.map(each => [keyOf(each.label), each]));
  const same = each => mine.get(keyOf(each.label))?.value === each.value;
  save(storage, [...before.filter(each => beside || !mine.has(keyOf(each.label)) || same(each)),
    ...[...mine.values()].filter(each => !before.some(old => keyOf(old.label) === keyOf(each.label) && old.value === each.value)).map(({label, value}) => ({label, value, url, tries, ...(written ? {written} : {})}))]);
}

/** After a check: the `placed` answers leave, the `silent` ones the AI gave no verdict on have been asked once more. Both [{label, value}]: words typed since then stay. */
export function settle(storage, {placed = [], silent = []}) {
  if (!placed.length && !silent.length) return;
  const has = (group, each) => group.some(one => keyOf(one.label) === keyOf(each.label) && one.value === each.value);
  save(storage, list(storage).filter(each => !has(placed, each)).map(each => (has(silent, each) ? {...each, tries: (each.tries || 0) + 1} : each)));
}
