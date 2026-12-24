// Which optional questions the session page's "Optional questions" card lists (pages/session-optional.js): the form's optional fields still empty,
// as the panel reports them (extension/review.js `optional`, never a consent). Pure, so test/unit/renderer/session-optional.test.js runs it without a window.
// None on a closed tab or an account page; none already listed in "Needs your attention".
/** A302: with nothing else left, the empty optional questions are what the person still sees before Send: their card opens by itself. */
export const opensOptional = (state, labels) => labels.length > 0 && Number(state?.count?.total) > 0 && !state.count.left;
/**
 * A302 (owner, 24 Dec 2026, via coordinator 27: "The drawer opens the list once"): opens `card` (its class list) for application `id` the first time opensOptional holds, and
 * remembers it in `opened` (a Set), so a fold by the person stays; an application not opened yet is drawn folded. -> whether it opened now.
 */
export function openOnce(card, id, state, labels, opened) {
  if (opened.has(id)) return false;
  const now = opensOptional(state, labels);
  card.classList.toggle('is-open', now);
  if (now) opened.add(id);
  return now;
}
export function optionalLabels(state, {gone = false, listed = []} = {}) {
  if (gone || !state || state.account) return [];
  return [...new Set(state.optional || [])].filter(label => label && !listed.includes(label));
}
