// An answer the person gave with Use while their form waits at a site's check: kept with that application on disk, and handed to the extension with its "check passed", which writes it before the form is judged again.
// Why (owner, 23 Dec 2026, asked via AskUserQuestion: "Keep it, fill after (Recommended)"; A216, seen live 22 Dec): nothing is typed into a page held at a check, yet the drawer offered Use there and said "Could not fill it in".
// Invariants: nothing is written while the check stands; each answer goes out once (to the open page, or to the form's kept copy when it is reopened); it goes with its application (Cancel); an agreement is never kept here: a tick is the person's own press.
// Guard: test/unit/main/after-check-answers.test.js. `forms`: lib/kept-forms.js createKeptForms.
const same = text => String(text || '').replace(/[\s*]+/g, ' ').trim().toLowerCase();

/** Pure: whether the form's report (lib/review.js) names `label` as an agreement. */
export const isAgreement = (state, label) => [...(state?.manual || []), ...(state?.asks || []).filter(ask => ask.agreement).map(ask => ask.label)]
  .some(each => same(each) && (same(label).startsWith(same(each)) || same(each).startsWith(same(label))));   // either may be the cut copy
/** Keep one answer, a newer one for the same field in its place. -> whether it is on disk. */
export function keepAnswer(forms, session, label, value) {
  if (!label || !value) return false;
  try { return forms.afterCheck.put(session, label, value); } catch { return false; }
}
/** The answers of a session whose check is passed, as [{label, value}]; they are the extension's from here on. */
export function takeAnswers(forms, session) {
  const given = Object.entries(forms.afterCheck?.of(session) || {}).map(([label, value]) => ({label, value}));
  if (given.length) forms.afterCheck.forget(session);
  return given;
}
/** The form is opened again (a restart): its kept copy takes each answer as the person's own, and the refill types it. One it has no question for stays kept. */
export function reopenAnswers(forms, session) {
  for (const [label, value] of Object.entries(forms.afterCheck?.of(session) || {})) if (forms.answerMine(session, label, value)) forms.afterCheck.put(session, label, null);
}
