// What a kept form (lib/kept-forms.js) never holds: a code the site sent, in one box or one letter a box, and the answer a robot check writes into its own hidden box. Pure.
// The page's reader leaves a code's boxes out by their shape (ready-fill/code-boxes.mjs); this is the last gate before the disk and the first after it, so a file an older version wrote is clean too.
// Why (24 Dec 2026, seen live): 0.9.107 kept one letter of an e-mailed code and a check's answer, and nothing removed them for 30 days; put back into a page, that answer makes an unsolved check look solved.
// Guard: test/guards/safety/kept-secrets.test.js.
import {isSecretQuestion} from '../renderer/question-filter.js';

const CHECK_ANSWER = /captcha-response(-\d+)?$|^cf-turnstile-response/i;   // words-ok: the check's own response box, as extension/panel-form.js finds it
const LETTERS = [4, 12];   // how many one-letter boxes make one code, as code-boxes.mjs
const rowOf = field => /^(.*\D)\d{1,2}$/.exec(String(field))?.[1] ?? null;

// The fields of split boxes: numbered alike, none holding more than one letter and one at least holding it (blank ones hold no code), with at most one wording among them, its number apart (the form's own short questions each have theirs).
function splitBoxes(places) {
  const rows = new Map();
  for (const each of places) { const row = rowOf(each.field); if (row !== null) rows.set(row, [...(rows.get(row) || []), each]); }
  const code = row => { const fields = new Set(row.map(each => each.field)).size; return fields >= LETTERS[0] && fields <= LETTERS[1] && row.every(each => String(each.value).length <= 1) && row.some(each => String(each.value).length === 1) && new Set(row.map(each => String(each.label || '').replace(/\d+/g, '').trim()).filter(Boolean)).size <= 1; };
  return new Set([...rows.values()].filter(code).flat().map(each => each.field));
}

/** `kept` (a kept form as it is on disk, or null) without a code or a check's answer: the same object when it holds none. */
export function withoutSecrets(kept) {
  if (!Array.isArray(kept?.answers)) return kept;
  const cleared = kept.cleared || [];
  const blanks = (kept.blanks || []).map(key => { const [field, ...label] = String(key).split('\n'); return {field, label: label.join('\n'), value: ''}; });
  const split = splitBoxes([...kept.answers.map(({field, label, answer}) => ({field, label, value: answer?.value ?? ''})), ...cleared.map(({field, label}) => ({field, label, value: ''})), ...blanks]);
  const own = ({field, label}) => !split.has(field) && !CHECK_ANSWER.test(field) && !isSecretQuestion(label);
  const answers = kept.answers.filter(own), left = cleared.filter(own);
  return answers.length === kept.answers.length && left.length === cleared.length ? kept : {...kept, answers, ...(kept.cleared ? {cleared: left} : {})};
}
