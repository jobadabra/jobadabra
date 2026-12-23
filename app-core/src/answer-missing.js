// A field the AI was asked about and left out of its answer: found by code, asked once more, and if still missing marked "unanswered" (never silent).
// A knockout it answered weakly (nothing saved settles it, not sure): asked once more to read the saved facts again, on the same engine.
// Used by app-core/src/extension.js answerForm. Guarded by app-core/test/extension.test.js (a dropped field is asked again, then marked).

// The asked fields that no answer names (any category, any value: an empty legal or demographic answer still counts as an answer).
export function missingFields(fields, answers) {
  const named = new Set((Array.isArray(answers) ? answers : []).map((a) => a?.field));
  return fields.filter((f) => !named.has(f.field));
}

// The follow-up note: the same task, only for the fields the first answer skipped.
export const MISSING_NOTE = 'Your first answer left these fields out. Return one answer for EACH field below: the answer if <profile>, <standard_answers> or the kit state it or you can propose one; otherwise value "" with its category (a salutation, gender or other personal-choice question with nothing stated is category "demographic" with value "").';

// What the extension gets for a field that is still missing: a kind with no value and the category "unanswered", so the panel and the pool say "the AI gave no answer".
export const unanswered = (field) => ({ field, value: '', category: 'unanswered', use: 'kind' });

const answersOf = (response) => JSON.parse(response.content.find((block) => block.type === 'text')?.text || '{}');

// The follow-up note for weak answers: the same task, only for the fields the first answer said nothing saved settles.
export const WEAK_NOTE = 'Your first answer said nothing saved settles these fields (fact "none"). Read <profile>, <standard_answers>, the CV facts and the search preferences again, in any wording or language: when one of them states the answer or it follows from one, answer with use "fill", that fact key and confidence "high", and put in note the saved words it rests on, copied exactly as they are written there; when none does, give the same answer as before with fact "none". Return one answer for EACH field below.';

// A weak answer: a knockout the AI said nothing saved settles, however sure it was, so it waits for the person (answer-facts.js typeGuess); any other guess is typed already. A restored value is the form's own.
// Why (19 Dec 2026, owner's 0.9.72 fill; every confidence since 23 Dec 2026): "What is your notice period?" was answered with fact "none" while the profile stated the notice, and 28 of the 53 such guesses in two weeks
// of fills said "high": how sure a guess is does not say whether a saved line settles it. A knockout guess is only proposed, so it waited for the person. The AI judges it again; the code only asks (CLAUDE.md: a weak AI answer is asked again).
// An empty answer is not asked again: there is no guess to settle, and a declaration nothing saved states is rightly empty (answer-examples.js).
export const weakAnswer = (answer, field) => answer?.category === 'knockout' && answer.fact === 'none' && String(answer.value ?? '').trim() !== '' && !field?.kept_value;

// The second answer is taken only when the saved words it quotes are in what the ask was given (the model's own fact key is not enough): a guess re-labelled with a fact stays a proposal.
const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/["'“”«»]/g, '').replace(/\s+/g, ' ').trim();
/** answer: the second ask's answer (its note holds the quote); given: the saved text the ask was sent. -> true when the quote, 8+ characters, is in it (case, accents, spaces and quote marks aside)
 * and holds every number of the answer's value ("2 weeks" cannot rest on the name line); whether words without a number follow from the quote is the AI's judgment. False for no note. */
export const quotesSaved = (answer, given) => {
  const quote = plain(answer?.note), figures = new Set(quote.match(/\d+/g) || []);
  return quote.length >= 8 && plain(given).includes(quote) && (String(answer.value ?? '').match(/\d+/g) || []).every((run) => figures.has(run));
};

// Asks once more for the skipped fields (ask(list, note) -> the AI's response) and adds what comes back to result.answers; then once for the weak answers,
// taking a second answer only where it now rests on a saved fact it quotes from `given` (what the ask was given). -> {retried: how many were asked again, stillMissing: the field ids still unanswered, reread: weak answers asked again, settled: of them, now on a fact}.
export async function askAgainForGaps(fields, result, ask, given = '') {
  if (!Array.isArray(result.answers) || !fields.length) return { retried: 0, stillMissing: [], reread: 0, settled: 0 };
  const gone = missingFields(fields, result.answers);
  if (gone.length) {
    const again = await ask(gone, MISSING_NOTE).then(answersOf).catch(() => ({}));
    result.answers = [...result.answers, ...(Array.isArray(again.answers) ? again.answers.filter((a) => gone.some((f) => f.field === a.field)) : [])];
  }
  const byId = Object.fromEntries(fields.map((f) => [f.field, f]));
  const weak = fields.filter((f) => result.answers.some((a) => a.field === f.field && weakAnswer(a, f)));
  let settled = 0;
  if (weak.length) {
    const again = await ask(weak, WEAK_NOTE).then(answersOf).catch(() => ({}));
    const better = new Map((Array.isArray(again.answers) ? again.answers : []).filter((a) => byId[a.field] && a.fact && a.fact !== 'none' && a.value !== '' && quotesSaved(a, given)).map((a) => [a.field, a]));
    result.answers = result.answers.map((a) => (weakAnswer(a, byId[a.field]) && better.has(a.field) ? (settled += 1, better.get(a.field)) : a));
  }
  return { retried: gone.length, stillMissing: missingFields(gone, result.answers).map((f) => f.field), reread: weak.length, settled };
}
