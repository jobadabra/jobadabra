// A restored form's dates and numbers get the meaning read they never had, once: a kept answer (desktop/lib/kept-forms.js) marked `recheck` whose value is a
// date or a number is asked again with the form's other questions, so the answer call's own checks (start-date.js applyStart: a start date is no notice period)
// read it; its verdict goes back to the kept form (env.onKeptChecked), which then trusts it. Owner, 19 Dec 2026 (0.9.71 retest A06: a restored form brought back
// 2027-02-01 under "notice period"): "Re-check dates/numbers" + "Check once, then trust". The value's shape only picks what is asked; the AI judges what it means.
// Guarded by app-core/test/kept-recheck.test.js.

// A date (2027-02-01, 1.2.2027, 01/02/27) or a number (6, 120 000, 3.5): the kinds of value a field's meaning decides; a name or a sentence is never asked again.
const DATE_OR_NUMBER = /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d[\d\s'.,]*)$/;
const plain = ({ recheck, ...answer }) => answer;   // the mark never reaches the page

/**
 * The kept answers ({answers, rest}, env.nightAnswers) with the restored dates and numbers moved to the questions asked, when an AI can be asked (`canAsk`).
 * `all`: the form's questions -> {answers, rest, rechecked: [{field, label}]}; null stays null; without an AI every answer comes back as kept.
 */
export function recheckKept(kept, all, canAsk) {
  if (!kept) return null;
  const again = canAsk ? kept.answers.filter((a) => a.recheck && DATE_OR_NUMBER.test(String(a.value ?? '').trim())) : [];
  // The restored value goes with its question (kept_value, answer-facts.js FACT_RULE): the check judges it, a value typed by hand and saved nowhere is not lost (Codex review on #4933).
  const fields = again.map((a) => { const f = all.find((each) => each.field === a.field); return f && { ...f, kept_value: String(a.value) }; }).filter(Boolean);
  const asked = new Set(fields.map((f) => f.field));
  return { answers: kept.answers.filter((a) => !asked.has(a.field)).map(plain), rest: [...kept.rest, ...fields], rechecked: fields.map((f) => ({ field: f.field, label: f.label, key: kept.answers.find((a) => a.field === f.field)?.recheck })),
    held: kept.answers.filter((a) => asked.has(a.field)).map(plain) };
}

/**
 * The restore as it was before the check, when the check call failed (a limit, a timeout) and only restored answers were asked: every kept answer, no AI
 * (review on #4933: a failed check must not lose a restore that worked with no AI). -> the response body, or null when other questions were asked too.
 */
export const keptOnly = (kept, asked) => (kept?.held?.length && asked.length === kept.held.length ? { answers: [...kept.answers, ...kept.held], eligible: true, usd: 0, night: true } : null);

/**
 * The check's answers settled against what was restored -> {answers (for this page), checked: [{field, label, key, answer}] for env.onKeptChecked}.
 * The AI only judges whether the restored value fits (review on #4933: never replace the person's own value): the same value keeps the restored one; an empty
 * answer makes it a question; another value is only proposed, never typed, and the kept form keeps the person's value as a proposal. A restored question with
 * no verdict is only proposed and stays unchecked.
 */
export function settleKept(kept, answers) {
  const list = answers || [], checked = [];
  if (!kept?.rechecked?.length) return { answers: list, checked };
  const settled = list.map((a) => {
    const asked = kept.rechecked.find((r) => r.field === a.field), held = kept.held.find((h) => h.field === a.field);
    if (!asked || !held) return a;
    // No verdict (answer-missing.js 'unanswered': the AI left it out, or start-date.js cleared a passed date): the restored value is only proposed, never
    // typed unconfirmed, and stays unchecked (Codex review on #4933).
    if (a.category === 'unanswered') return { ...held, use: 'propose' };
    // The same value: the person's own text with the check's use, confidence and note, so its doubt stays a proposal (Codex review on #4933).
    if (a.value === '' || String(a.value).trim() === String(held.value).trim()) { const verdict = a.value === '' ? a : { ...a, value: held.value }; checked.push({ ...asked, answer: verdict }); return verdict; }
    // Another value: this page proposes the AI's; the kept form keeps the person's own value, checked but only proposed, never typed unasked (review on #4933).
    checked.push({ ...asked, answer: { ...held, use: 'propose' } });
    return { ...a, use: 'propose', guess: undefined };
  });
  return { answers: [...settled, ...kept.held.filter((h) => !list.some((a) => a.field === h.field)).map((h) => ({ ...h, use: 'propose' }))], checked };
}
