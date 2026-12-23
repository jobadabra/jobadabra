// Before a question is put to the person: does anything they saved already answer it? The same look-up the form check uses (lib/check-facts.js: Profile, standard answers, CV and Experience, read by meaning, the saved lines checked by the code).
// Why (owner, 23 Dec 2026: "ask the user only when we need his input"): the queue saw only the saved answers and the NAMES of Your details, so salary, SaaS experience and main language were asked although Strategy or the CV says them.
// A question set aside is handed to the next fill with the saved line that answers it (app-core/src/saved-pointers.js); a form that still leaves it empty puts it to the person, so nothing stays empty unsaid.
// Invariants: only what lib/check-facts.js mayLookUp allows is looked up (never a consent, a private trait, a permit or a statement only the person can make); not looked = asked as before; nothing is deleted and no answer is written here; the line is kept as a hash, never its text.
// Guard: test/unit/main/ask-sources.test.js.
import {linesAt, mayLookUp} from './check-facts.js';
import {log} from './log.js';
import {cached} from './question-verdicts.js';
import {keyOf} from '../renderer/question-filter.js';

// The look-up itself (lib/check-facts-given.js savedFactsFor) is given at the app's start: it reads the extension's whole server side, which imports this file.
let lookUpSaved = null;
/** Sets the look-up every list and fill uses. Without one, nothing is looked up and questions are asked as before. */
export const useSavedFacts = lookUp => { lookUpSaved = lookUp; };

// The line was handed to a fill already and the field stayed empty: on another form than the one asking now, or on one recorded since (lib/question-verdicts.js record).
const given = (verdict, url) => !!verdict.sourceMissed || (!!url && !!verdict.sourceHad && verdict.sourceHad.url !== url);

/** Whether a question is set aside now because a saved line answers it (its verdict's own mark), for a list that cannot wait for the look-up. */
export const heldBySource = verdict => !!verdict?.sourceHad && !verdict.sourceMissed;

/** The saved lines (of `saved`) that answer questions of a form an earlier fill left empty -> [{question, lines}]. */
export function savedLinesFor(storage, labels, saved) {
  const known = cached(storage);
  return labels.map(question => ({question, lines: linesAt(known[keyOf(question)]?.sourceHad?.at, saved)})).filter(each => each.lines.length);
}

/** Which of `labels` a saved source answers -> {answered: Set, looked}. looked false: no AI, or the person's texts could not be read, so nothing is known. */
export async function answeredBySources(storage, labels, {url = '', ai = {}, savedFacts = lookUpSaved} = {}) {
  const known = cached(storage), open = labels.filter(label => mayLookUp({kind: 'answer'}, known[keyOf(label)]) && !given(known[keyOf(label)], url)).map(label => ({url, label}));
  if (!savedFacts) log('questions', 'not looked up in what is saved: the look-up was not started');
  if (!savedFacts || (!ai.client && !ai.apiKey)) return {answered: new Set(), looked: false};
  if (!open.length) return {answered: new Set(), looked: true};
  const found = await savedFacts(storage, open, ai);
  const answered = found ? open.filter(item => found.answered.has(`${url}|${item.label}`)).map(item => item.label) : [], now = {...cached(storage)};
  const fresh = answered.filter(label => !now[keyOf(label)].sourceHad), judged = item => found && !answered.includes(item.label) && !found.left?.has(`${url}|${item.label}`);
  const gone = found?.counts?.noReply ? [] : open.filter(item => judged(item) && now[keyOf(item.label)].sourceHad).map(item => item.label);   // the line it rested on was changed or removed: asked again
  for (const label of gone) { const {sourceHad: _was, ...rest} = now[keyOf(label)]; now[keyOf(label)] = rest; }
  for (const label of fresh) now[keyOf(label)] = {...now[keyOf(label)], sourceHad: {url, at: found.at?.get(`${url}|${label}`) || []}};
  if (fresh.length || gone.length) storage.saveSettings({questionVerdicts: now});
  return {answered: new Set(answered), looked: !!found};
}

/** What we learned's rows without those a source answers -> {ask, answered}. A row with a suggestion or an answer to check stays: it is no question. */
export async function withoutAnswered(storage, rows, options) {
  const open = rows.filter(row => !row.proposal && (!row.details || row.details.kind === 'open'));
  const {answered} = await answeredBySources(storage, open.map(row => row.question), options).catch(() => ({answered: new Set()}));
  const has = row => open.includes(row) && answered.has(row.question);
  return {ask: rows.filter(row => !has(row)), answered: rows.filter(has)};
}
