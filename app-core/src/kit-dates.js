// A drafted answer naming a start date that has passed is never typed or sent from the kit: it is asked again (A230). The kit's writer reads the date out of its own answer (start_date, src/ai/kit.py).
import { passed } from './start-date.js';

// A kit drafted before start_date existed says nothing about dates: an answer of it that holds a year or a numeric date is read again by the answer call, which judges what it means.
// Why (#5267 e2e, 23 Dec 2026): "any number" held every old kit's years of experience and notice period back and left them empty; the shape only picks what is asked.
const DATED = /\b(?:19|20)\d\d\b|\b\d{1,2}[./-]\d{1,2}[./-]\d\d\b/;
const stale = (each, now) => {
  if (typeof each.start_date !== 'string') return DATED.test(String(each.answer ?? ''));
  return passed(each.start_date, now) && 'date';   // known to be past, not only unread
};

/** The kit's answers with the stale ones marked `old` (the fill takes their value off the page and asks again). */
export const markOld = (answers = [], { now = Date.now() } = {}) => answers.map((each) => { const old = stale(each, now); return old ? { ...each, old } : each; });

/** The kit's stale answers that stand for a form field, as text: what a kept form or a batch must not put back unread. */
export const oldKitValues = (kit, { now = Date.now() } = {}) => new Set(markOld(kit?.answers, { now }).filter((each) => each.old && each.field).map((each) => String(each.answer).trim()));

/**
 * What the answer call says for a field the kit held a stale answer for: the same value, or a date the code counted from the notice period, stands; any other value
 * is only proposed, so a new number is never typed on the AI's word alone. -> the answers.
 */
export function settleOld(answers, kit, { now = Date.now() } = {}) {
  const old = new Map(markOld(kit?.answers, { now }).filter((each) => each.old && each.field && typeof each.start_date !== 'string').map((each) => [each.field, String(each.answer).trim()]));
  return answers.map((a) => (old.has(a.field) && a.value !== '' && !a.computed && String(a.value).trim() !== old.get(a.field) ? { ...a, use: 'propose', guess: undefined } : a));
}

// Only what filling a form needs: never the job analysis or the JSON's other internals.
export function kitForForm(kit, now) {
  return {
    // A drafted answer about who the person is never types itself: the fill asks for it and checks it (demographic-check.js).
    answers: markOld(kit.answers, { now }).filter((a) => a.field && a.category !== 'demographic').map(({ field, question, answer, needs_review, category, declares, old }) => ({ field, question, answer, needs_review: !!needs_review, category: category || '', ...(declares ? { declares } : {}), ...(old ? { old } : {}) })),
    cover_letter: kit.cover_letter || '',
    check_before_sending: kit.check_before_sending || [],
  };
}
