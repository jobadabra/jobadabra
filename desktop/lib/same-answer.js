// Whether two saved answers are surely the same, told by code: only then may one of them leave the lines a form is filled from (lib/fact-join.js).
// Why (A307, 24 Dec 2026): the AI's "same" alone folded an answer away, so 5,000 a month could hide behind 56,000 a year, or a remote day rate behind the on-site one. Its word is still needed; it is no longer enough.
// Pure. Unsure = not the same: both answers stay and the person chooses. Guard: test/unit/main/answers-stay-apart.test.js.
import {canonical, joinSalary, salaryUnits, splitSalary} from '../renderer/question-values.js';

const PARTS = ['currency', 'period', 'basis'];
const flat = value => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/[.!]+$/, '');
const inValue = value => { const exact = splitSalary(value), said = salaryUnits(value); return Object.fromEntries(PARTS.map(part => [part, exact[part] || said[part]])); };
// The number of an amount that holds nothing else but its units ("CHF 118'000 per year" -> "118000"); '' for any other words, so a condition written in the answer is never overlooked.
function amount(value) {
  const {currency} = inValue(value), bare = flat(value).replace(currency.toLowerCase(), '').replace(/\b(per|a|gross|net|hour|day|week|month|year|hourly|daily|weekly|monthly|yearly|annually|annual)\b|\//g, '').trim();
  return /^(\d+|\d{1,3}([,.'’ ]\d{3})+)$/.test(bare) ? bare.replace(/\D/g, '') : '';
}

/** Whether two answers {label, value} name different units, in the answer or in its question; a unit only one of them names is no difference. */
export function unitsDiffer(one, other) {
  const [a, b] = [one, other].map(({label, value}) => { const own = inValue(value), asked = salaryUnits(label); return Object.fromEntries(PARTS.map(part => [part, own[part] || asked[part]])); });
  return PARTS.some(part => a[part] && b[part] && a[part] !== b[part]);
}
/** Whether two answers {label, value} surely say the same: the same words, the same duration or the same amount, and no unit that differs. */
export function sameAnswer(one, other) {
  if (!flat(one.value) || unitsDiffer(one, other)) return false;
  const [a, b] = [one.value, other.value];
  return flat(a) === flat(b) || (!!amount(a) && amount(a) === amount(b)) || (!!canonical('duration', a) && canonical('duration', a) === canonical('duration', b));
}
/** The answer with the units its question named, when it is a bare number ("56,000" to "(in USD)" -> "56,000 USD"); any other answer as it is. Asked before an answer moves to another line's label. */
export function withAskedUnits({label, value}) {
  const asked = salaryUnits(label);
  return asked.currency && /^\d[\d'’,.\s]*$/.test(String(value).trim()) ? joinSalary({number: String(value).trim(), ...asked}) : value;
}
