// The questions a form already answers, sent by the extension with the open ones (extension/filled-context.js), checked here and given to the answer call as context.
// Why (A157, 22 Dec 2026, met live on 0.9.89): the place the applicant chose on the form (Nebius: Zurich of Amsterdam, London and Zurich) decides which country a
// permit question is about (work-answer.js PERMIT_RULE); without it the work table read every country of the posting and could not answer.

const MOST_ROWS = 20, MOST_VALUE = 80, MOST_LABEL = 300;
const text = (value, most) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');

/** The request's filled_fields, kept only as plain short rows. -> [{field, label, value}] */
export function filledOf(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MOST_ROWS).map((row) => ({ field: text(row?.field, MOST_LABEL), label: text(row?.label, MOST_LABEL), value: text(row?.value, MOST_VALUE + 1) }))
    .filter((row) => row.field && row.value && row.value.length <= MOST_VALUE);
}

/** The request's unanswered_fields (the form's questions nothing answers yet), kept only as plain short rows. -> [{field, label}] */
export function openOf(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MOST_ROWS).map((row) => ({ field: text(row?.field, MOST_LABEL), label: text(row?.label, MOST_LABEL) })).filter((row) => row.field && row.label);
}

/** The prompt blocks, '' when there are none: the form's answered and unanswered questions, context only, never answered. */
export const filledBlock = (filled, open = []) => [
  filled.length ? `<filled_fields>\nQuestions this form already answers (context only; never answer them):\n${JSON.stringify(filled)}\n</filled_fields>` : '',
  open.length ? `<unanswered_fields>\nQuestions this form has not answered yet (context only; never answer them):\n${JSON.stringify(open)}\n</unanswered_fields>` : '',
].filter(Boolean).join('\n\n');
