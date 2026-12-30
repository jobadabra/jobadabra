// A restored form's dates and numbers get the meaning read they never had, once: a kept answer (desktop/lib/kept-forms.js) marked `recheck` whose value is a
// date or a number is asked again with the form's other questions, so the answer call's own checks (start-date.js applyStart: a start date is no notice period)
// read it; its verdict goes back to the kept form (env.onKeptChecked), which then trusts it. Owner, 19 Dec 2026 (0.9.71 retest A06: a restored form brought back
// 2027-02-01 under "notice period"): "Re-check dates/numbers" + "Check once, then trust". The value's shape only picks what is asked; the AI judges what it means.
// Guarded by app-core/test/kept-recheck.test.js.

import { canDeclare } from './declared-facts.js';
import { readsAsKnockout } from './knockout-check.js';

// A date (2027-02-01, 1.2.2027, 01/02/27) or a number (6, 120 000, 3.5): the kinds of value a field's meaning decides; a name or a sentence is never asked again.
const DATE_OR_NUMBER = /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d[\d\s'.,]*)$/;
// A kept link is asked once too: one typed before the fill read what a box asks for may stand in a box that wants a piece of work (A110, 21 Dec 2026).
const LINK = /^(?:https?:\/\/|www\.)\S+$/i;
const plain = ({ recheck, key, mine, permit, gone, doubt, facts, asked, ...answer }) => answer;   // the marks never reach the page
// Why (20 and 21 Dec 2026, coordinator 27: a kept form "may hold such an answer from before the fix"; A71, a wrong "No" to the right to work): a choice, a tick or a short answer to a written
// question may be a declaration nothing saved states (declared-facts.js) or a knockout read only once (knockout-check.js), so one never judged (no `declares`), or judged by an older build
// ('none'), is asked once, then 'settled'. By the control's shape only; what the person answered themselves (`mine`) is never asked.
const mayDeclare = (a, field) => !a.mine && (!a.declares || a.declares === 'none') && canDeclare(a, field);
// A permit or sponsorship answer kept from before the code answered those from the person's table (work-answer.js) is worked out again, never brought back as it was. The person's own stays.
// An answer read back from a page carries no fact, so the app marks a permit question's (`permit`, desktop/lib/kept-forms.js; Codex review on #5098).
const stale = (a) => !a.mine && (a.permit === true || ['work_permit', 'sponsorship'].includes(a.fact)) && a.computed !== 'work_table';
const suggested = ({ choice, ...answer }) => (choice || stale(answer) ? { ...answer, use: 'propose' } : answer);   // never judged: shown, not typed

/**
 * The kept answers ({answers, rest}, env.nightAnswers) with the restored dates and numbers moved to the questions asked, when an AI can be asked (`canAsk`).
 * `all`: the form's questions -> {answers, rest, rechecked: [{field, label}]}; null stays null; without an AI every answer comes back as kept.
 */
export function recheckKept(kept, all, canAsk, old = new Set()) {
  if (!kept) return null;
  const fieldOf = (a) => all.find((each) => each.field === a.field), dated = (a) => a.recheck && (DATE_OR_NUMBER.test(String(a.value ?? '').trim()) || LINK.test(String(a.value ?? '').trim()));
  // A value the kit now marks old (kit-dates.js, A230) is read again however often it was restored; with no AI it is only proposed, never typed.
  const gone = (a) => !a.mine && (a.doubt === true || old.has(String(a.value ?? '').trim()));   // `doubt`: a saved line changed since bears on it (kept-open.js, A309)
  const rows = kept.answers.map((a) => (gone(a) ? { ...a, use: 'propose', gone: true } : !stale(a) && !dated(a) && mayDeclare(a, fieldOf(a)) ? { ...a, choice: true } : a));
  const again = canAsk ? rows.filter((a) => stale(a) || dated(a) || a.gone || a.choice) : [];
  // The restored value goes with its question (kept_value, answer-facts.js FACT_RULE): the check judges it, a value typed by hand and saved nowhere is not lost (Codex review on #4933).
  const fields = again.map((a) => { const f = all.find((each) => each.field === a.field); return f && (stale(a) ? f : { ...f, kept_value: String(a.value) }); }).filter(Boolean);
  const asked = new Set(fields.map((f) => f.field));
  return { answers: rows.filter((a) => !asked.has(a.field)).map(suggested).map(plain), rest: [...kept.rest, ...fields], rechecked: fields.map((f) => ({ field: f.field, label: f.label, ...(rows.find((a) => a.field === f.field)?.gone ? { gone: true } : {}), key: rows.find((a) => a.field === f.field)?.recheck ?? rows.find((a) => a.field === f.field)?.key, ...(LINK.test(String(rows.find((a) => a.field === f.field)?.value ?? '').trim()) ? { link: true } : {}), ...(stale(rows.find((a) => a.field === f.field)) ? { replace: true } : {}) })),
    // A stale permit answer is downgraded before its mark goes: a failed check must not bring it back as one to type (Codex review on #5098).
    held: rows.filter((a) => asked.has(a.field)).map((a) => plain(stale(a) ? suggested(a) : a)) };
}

/**
 * Why each question of a restored form went to the AI again, as counts for the log, never a word of it: `changed` (another value on the page, a saved detail that bears on it, an old kit value), `never` (not asked before),
 * `permit_open` (a permit question the person's table could not answer yet) and `not_remembered` (asked before, nothing changed: a fault of ours). `known`: env.nightAnswers' answer with `seen`; `asked`: the fields sent; `rechecked`: recheckKept's.
 */
export function whyAskedAgain(known, asked, rechecked = [], isPermit = () => false) {
  const open = new Set((known?.open || []).map((each) => each.field)), gone = new Set(rechecked.filter((each) => each.gone).map((each) => each.field)), seen = known?.seen || {}, why = {};
  const reason = (f) => (open.has(f.field) ? (isPermit(f.label) ? 'permit_open' : 'changed') : gone.has(f.field) || seen[f.field] === 'changed' ? 'changed' : seen[f.field] ? 'not_remembered' : 'never');
  for (const f of asked) why[reason(f)] = (why[reason(f)] || 0) + 1;
  return why;
}

/** Everything a restore holds, with no AI: the answers, and the values still waiting for their one reading (one that could be wrong is shown, never typed). */
export const restoredOf = (kept) => [...kept.answers, ...kept.held.map(suggested)];
/**
 * The restore as it was before the check, when the check call failed (a limit, a timeout) and only restored answers were asked: every kept answer, no AI
 * (review on #4933: a failed check must not lose a restore that worked with no AI). -> the response body, or null when other questions were asked too.
 */
export const keptOnly = (kept, asked) => (kept?.held?.length && asked.length === kept.held.length ? { answers: restoredOf(kept), eligible: true, usd: 0, night: true } : null);

/**
 * The check's answers settled against what was restored -> {answers (for this page), checked: [{field, label, key, answer}] for env.onKeptChecked}.
 * The AI only judges whether the restored value fits (review on #4933: never replace the person's own value): the same value keeps the restored one; an empty
 * answer makes it a question; another value is only proposed, never typed, and the kept form keeps the person's value as a proposal. A restored question with
 * no verdict is only proposed and stays unchecked.
 */
export function settleKept(kept, answers) {
  // Why (A328, 24 Dec 2026, seen live on 0.9.111): an old answer whose fact had changed stayed in the kept form when the AI gave another, and the next restart typed it. One no longer confirmed is dropped there (`drop`); the AI's is offered.
  const without = (asked, held) => ({ ...asked, drop: true, answer: { ...held, use: 'propose' } });
  const list = answers || [], checked = [];
  if (!kept?.rechecked?.length) return { answers: list, checked };
  const settled = list.map((a) => {
    const asked = kept.rechecked.find((r) => r.field === a.field), found = kept.held.find((h) => h.field === a.field);
    if (!asked || !found) return a;
    const { choice, ...held } = found;
    // No verdict (answer-missing.js 'unanswered': the AI left it out, or start-date.js cleared a passed date): the restored value is only proposed, never
    // typed unconfirmed, and stays unchecked (Codex review on #4933).
    // Why (A153, 22 Dec 2026, met live on 0.9.88): the table could not settle it either ('' and not its own answer), and that nothing replaced the "Yes" that was in the form. An answer already there is never replaced by nothing: it is offered again.
    if (asked.replace && a.value === '' && a.computed !== 'work_table' && String(held.value ?? '').trim() !== '') { const offered = { ...held, use: 'propose', declares: 'held' }; checked.push({ ...asked, answer: offered }); return offered; }
    if (asked.replace) { checked.push({ ...asked, answer: a }); return a; }   // worked out again from the table: the old value never comes back
    // A link was asked only whether the box wants a piece of work: the same link back stays as it was, typed or proposed (the kept value states no fact, which would read as a new guess; Codex review on #5128).
    if (asked.link && String(a.value).trim() === String(held.value).trim()) { const verdict = { ...held, declares: a.declares || held.declares }; checked.push({ ...asked, answer: verdict }); return verdict; }
    if (a.category === 'unanswered') return { ...held, use: 'propose' };
    // A legal reading (an agreement, a certification, a declaration in a text box or a tick) is never an ordinary answer, with or without `declares`: what it says holds, the old value does not come back (Codex review on #4991).
    if (a.category === 'legal') { checked.push({ ...asked, answer: a }); return a; }
    // A choice was asked only whether it is a declaration: one the AI says is not comes back as it was, whatever the AI would answer now. "Worked here before" is one: its answer follows the CV's history, so an older "No" is compared below.
    // A knockout is not: its answer was read twice now, the old one was not, so the two are compared below.
    if (choice && a.declares === 'settled' && !readsAsKnockout(a)) { const verdict = { ...held, declares: 'settled' }; checked.push({ ...asked, answer: verdict }); return verdict; }
    // No word on it is "not known", never "ordinary": the old value is shown, not typed, and stays unchecked.
    if (choice && !a.declares) return { ...held, use: 'propose' };
    // The same value: the person's own text with the check's use, confidence and note, so its doubt stays a proposal (Codex review on #4933).
    if (asked.gone && String(a.value).trim() !== String(held.value).trim()) { checked.push(without(asked, held)); return a.value === '' ? a : { ...a, use: 'propose', guess: undefined }; }
    if (a.value === '' || String(a.value).trim() === String(held.value).trim()) { const verdict = a.value === '' ? a : { ...a, value: held.value }; checked.push({ ...asked, answer: verdict }); return verdict; }
    // Another value: this page proposes the AI's; the kept form keeps the person's own value, checked but only proposed, never typed unasked (review on #4933).
    checked.push({ ...asked, answer: { ...held, use: 'propose' } });
    return { ...a, use: 'propose', guess: undefined };
  });
  return { answers: [...settled, ...kept.held.filter((h) => !list.some((a) => a.field === h.field)).map(({ choice, ...h }) => ({ ...h, use: 'propose' }))], checked };
}
