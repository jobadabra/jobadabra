// A work-permit or sponsorship question that names no place ("… in the location of the role?", "… in that country?") is answered per job, from Nationality and the zones of Your details.
// An answer to one is true for the one job it was given for: it is never kept for every job, and a line saved before stays in the Profile, where the person sees it, but no form and no scoring reads it.
// Why (A86, 21 Dec 2026, met live on 0.9.82): "Are you legally authorized to work in the location of the role?: No", given on a form for a job in London, answered a job in Berlin "No", sure, for a person
// who may work freely in the EU. The AI judged each question already (lib/question-reuse.js: `asks`, and the row it is read from); nothing here reads words.
// Guarded by test/guards/safety/placeless-permits.test.js.
import {keyOf} from '../renderer/question-filter.js';
import {splitMark} from '../renderer/question-kind.js';
import {filedAs} from '../shared/app-core/same-question.js';

/** Whether a kept verdict (settings.questionVerdicts) is such a question: it asks the right to work or sponsorship, Nationality or the zones answer it, and it names no country (no row of its own: question-reuse.js fromEligibility). */
const placeless = verdict => Boolean(verdict?.asks) && verdict.reuse === 'details' && !verdict.from;

/** Every such question this install knows, as keys (question-filter.js keyOf): the judged ones, and the older Work eligibility lines the AI read as "answered per job" (lib/eligibility-older.js). */
function keysOf(storage) {
  const {questionVerdicts = {}, eligibilityOlder} = storage.settings?.() || {};
  return new Set([...Object.keys(questionVerdicts || {}).filter(key => placeless(questionVerdicts[key])),
    ...(eligibilityOlder?.lines || []).filter(line => line.about === 'per_job').map(line => keyOf(line.label))].filter(Boolean));
}

/** Whether this question is one; false when it was never judged. */
export const isPlaceless = (storage, question) => { const keys = keysOf(storage); return filedAs(question).some(text => keys.has(keyOf(text))); };   // a long question was judged under its cut beginning before 24 Dec 2026 (A334): either name holds it

/** Whether it was judged a right-to-work or sponsorship question at all: the table answers those (app-core/src/work-answer.js), so a kept answer to one is asked once more. */
export const isPermit = (storage, question) => filedAs(question).some(text => Boolean(storage.settings?.()?.questionVerdicts?.[keyOf(text)]?.asks)) || isPlaceless(storage, question);

/** The lines ({label, value}) of Work eligibility that may be read for any job. */
export function placed(storage, lines) {
  const keys = keysOf(storage);
  return keys.size ? (lines || []).filter(line => !keys.has(keyOf(line.label))) : lines || [];
}

/** A saved page's text without its lines that answer such a question ("- Question: answer", "| Question | answer |"). The page itself is never changed. */
export function withoutPlaceless(storage, text) {
  const keys = keysOf(storage);
  if (!keys.size || !text) return text;
  const asks = line => { const own = splitMark(line).text.replace(/^\s*[-*•|]\s*/, ''); return [...own.matchAll(/[:|]/g)].some(({index}) => filedAs(own.slice(0, index)).some(text => keys.has(keyOf(text)))); };
  return String(text).split('\n').filter(line => !asks(line)).join('\n');
}

/**
 * An answer the person gave in the app to such a question: kept in its own form (`forms`: lib/kept-forms.js, `session`: the closed form it was asked on), never as a fact for every job.
 * -> null for any other question (the caller saves it as before); {ok: true} when it was asked on a form: kept there, or, when that form's copy is gone, asked again on the page as it is filled again;
 * {ok: false, error} with no form to keep it in.
 */
export function answeredHere(storage, forms, question, answer, session = '') {
  if (!isPlaceless(storage, question)) return null;
  if (!session) return {ok: false, error: 'This field cannot be saved as a reusable answer.'};
  return {ok: true, kept: forms.answerMine(session, question, answer)};
}
