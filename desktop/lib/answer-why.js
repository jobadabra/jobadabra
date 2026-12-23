// "Why?" on an answer of a sent application (Application → Submitted): one job's record of how its answers came about (answer-chain.js) as one fixed reason per answer, for the drawer's words (helpers.why*).
// Why (owner, 23 Dec 2026: "Why we found a particular answer or we didnd't find any"; the picture approved the same day: "Yes, build it (Recommended)").
// Invariants: read on this computer when the drawer asks and kept nowhere else; a source it does not know, or an answer that is not the one sent, gives no reason rather than a guess. Guard: test/unit/main/answer-why.test.js.
import {answerChainsFor} from './answer-chain.js';

const has = (text, words) => String(text || '').includes(words);
const none = step => step.fact === 'none' || has(step.note, 'nothing saved states it');

/** Pure: the step that won -> {code, line?}, or null when its source is not one we have words for. */
function sourceOf(step) {
  const place = String(step?.place || '');
  if (/^you\b/.test(place)) return {code: 'whyYou'};
  if (place.startsWith('your details')) return {code: 'whyDetails'};
  if (place === 'your CV') return {code: 'whyCv'};
  if (place === 'the earlier fill') return {code: 'whyEarlier'};
  if (place === 'standard answer (demographics)') return {code: 'whyDecline'};
  if (place !== 'kit' && place !== 'AI') return null;
  if (has(step.note, 'work permit rules') || has(step.note, 'work_table')) return {code: 'whyPermit'};
  if (has(step.note, 'worked out by the app')) return {code: 'whyWorkedOut'};
  const kind = place === 'kit' ? 'whyKit' : 'whyAi';
  return step.quote ? {code: `${kind}Line`, line: step.quote} : {code: none(step) ? `${kind}None` : kind};
}

/** Pure: a field's record -> {question, answer, code, line?, had?}, or null: `answer` is what the form held last, `had` what we had filled before the person changed it. */
export function whyOf(field) {
  if (!field?.question) return null;
  const gave = field.kept || field.wrote || '', source = field.won && sourceOf(field.won);
  if (field.corrected) return field.corrected.value && gave ? {question: field.question, answer: field.corrected.value, code: source?.code === 'whyDetails' ? 'whyYouDetails' : 'whyYouHad', had: gave} : null;
  return source && field.outcome === 'filled' && gave ? {question: field.question, answer: gave, ...source} : null;
}

/** The reasons for one job's answers, in the form's order; none when this computer has no record of it. */
export const whysFor = (storage, jobUrl) => Object.values(answerChainsFor(storage).read(jobUrl)?.fields || {}).map(whyOf).filter(Boolean);
