// What an answer call may see of the questions a form already answers: a place the applicant chose on this form tells which country a permit question is about.
// Why (A157, 22 Dec 2026, met live on 0.9.89): Nebius lists Amsterdam, London and Zurich; the person chose Zurich in the form's Location, but the answer call saw only the open
// questions, so the work table read all three countries, they disagreed, and the sponsorship question stayed the person's though the Swiss B permit answers it.
// Never sent: a contact detail (yours, filled by the fill itself), a file, a free-text answer, a password, a box, a consent, a value over 80 characters or one that holds an address, a link or a number.

// Contact and CV field ids the answer call never gets (flow.js openQuestions).
export const PERSONAL = /^(first_name|last_name|preferred_name|email|phone|resume|resume_text|cover_letter|cover_letter_text|longitude|latitude)$/;
const QUESTION_KINDS = new Set(['select', 'combobox', 'radio', 'text']);
const LONGEST = 80;
const PRIVATE = /@|https?:|www\.|\d[\d\s().+-]{5,}\d/;   // an e-mail address, a link, a phone-like number: a privacy floor, not a judgment

/** The filled questions whose shown value may go along. `form`: the rows __jobadabraDescribeForm read; `contact`: the ids your contact details fill. -> rows */
export const contextRows = (form, contact) => (form || []).filter(f => f.filled && !f.legal && QUESTION_KINDS.has(f.type) && !PERSONAL.test(f.field) && !contact.has(f.field));

/** The questions nothing answers yet that this call does not ask (held for the person to confirm): their id and label only, no value. -> [{field, label}] */
export const openRows = (form, asked, contact) => {
  const sent = new Set((asked || []).map(f => f.field));
  return (form || []).filter(f => !f.filled && !f.legal && QUESTION_KINDS.has(f.type) && !PERSONAL.test(f.field) && !contact.has(f.field) && !sent.has(f.field))
    .map(({field, label}) => ({field, label}));
};

/** Each row with the value it shows (`shown`: {field: text}), only a short, plain one. -> [{field, label, value}] */
export const withShown = (rows, shown) => rows.map(({field, label}) => ({field, label, value: String(shown?.[field] || '').replace(/\s+/g, ' ').trim()}))
  .filter(({value}) => value && value.length <= LONGEST && !PRIVATE.test(value));
