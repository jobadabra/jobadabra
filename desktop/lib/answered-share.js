// How much of the last forms' questions about the person was answered without them, for Profile → About you: answered from what they told us, filled with our guess, left for them.
// Why (owner, 23 Dec 2026: after a few tens of applications "we should already know how to fill almost 100% of the forms"): the person sees how close that is, from their own forms.
// Invariants: counts only, read from this computer's own fill records (lib/learning-counts.js), nothing sent; no form with a judged question = null, never a made-up number.
// Guard: test/unit/main/answered-share.test.js.
import {answerChainsFor} from './answer-chain.js';
import {formCounts} from './learning-counts.js';

export const FORMS = 12;
export const DEMO_SHARE = {forms: 12, known: 214, guessed: 15, left: 20};

/** Pure: per-form counts, newest first -> {forms, known, guessed, left} over the newest `most` forms that asked something about the person, or null. */
export function shareOf(counts, most = FORMS) {
  const asked = counts.filter(each => (each?.fields_from_profile || 0) + (each?.fields_guessed || 0) + (each?.fields_needed_person || 0) > 0).slice(0, most);
  const sum = name => asked.reduce((all, each) => all + (each[name] || 0), 0);
  return asked.length ? {forms: asked.length, known: sum('fields_from_profile'), guessed: sum('fields_guessed'), left: sum('fields_needed_person')} : null;
}
/** The share of this install's newest forms; null before the first one. */
export const answeredShare = storage => shareOf(answerChainsFor(storage).list().map(each => formCounts(storage, each.jobUrl)));
