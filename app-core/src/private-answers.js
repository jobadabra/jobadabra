// An identity, tax, bank or card number is the person's to type: no AI answer for such a field is typed or proposed (31 Dec 2026: the marks below only kept the values out of records).
// The marks are the ones already there: the answer call's private_fields (the AI, any language) and the record's secret-label floor (fill-values.js). Guard: app-core/test/private-answers.test.js.
import { held, savedLines } from './declared-facts.js';
import { secretLabel } from './fill-values.js';

// The floor's words are read only on a box a value is typed into: "secret" or "token" in a long question or a list is not a number to keep out.
const TYPED = ['', 'text', 'number', 'tel', 'password', 'search'];
const plain = (text) => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const marked = (field, named) => !['checkbox', 'radio'].includes(field.type) && (named || (TYPED.includes(field.type || '') && secretLabel(field.label)));
/** True when the person saved this very value for this very question: a line that says "<question>: <value>". */
const theirs = (field, value, lines) => lines.some((line) => plain(line) === plain(`${field.label} ${value}`));

/** The answers without what the AI gave for a private field: a required one is left to the person ('held'), an optional one stays empty. `named`: the call's private_fields; `lines`: the saved lines. */
export function leavePrivate(answers, { fields, named = [], lines = savedLines() }) {
  const byId = new Map(fields.map((f) => [f.field, f])), private_ = new Set(named);
  return answers.flatMap((a) => {
    const field = byId.get(a.field);
    if (!field || String(a.value ?? '') === '' || !marked(field, private_.has(a.field)) || theirs(field, a.value, lines)) return [a];
    return field.required ? [held(a, field.type)] : [];
  });
}

// A drafted number is one short line; a longer draft under a question that mentions a secret is the person's prose, not a number.
const draftedNumber = (each) => String(each.answer ?? '').length <= 60 && !String(each.answer ?? '').includes('\n') && marked({ label: each.question, type: each.type }, false);
/** The kit ({answers: [{field, question, answer}]}) without a drafted value for a box the floor marks: the page fills the kit's drafts with no AI call. Entries with no field (the person's own answers for the job) stay. */
export const leaveKitPrivate = (kit) => (kit?.answers ? { ...kit, answers: kit.answers.filter((each) => !(each.field && draftedNumber(each))) } : kit);
