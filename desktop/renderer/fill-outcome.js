// What a finished fill comes to, from the panel's own count: one answer for the "Form filled" notice and the Applying card.
// Owner, 17 Dec 2026 (relayed): "Form filled ✓ … 0 fields filled", a sign-in page called "Form filled", 27 filled beside 16 of 17 required,
// and 5 left beside 5 remaining of 12: the notice counted the extension's raw tally while the Applying screen counted the panel's report
// (formCounts, the one source of its n/N).

import {openNames} from './asked-items.js';
import {formCounts} from './session-summary.js';

const ACCOUNT_PAGES = ['account', 'sign-up', 'signing-in', 'signing-up'];

/**
 * The outcome of a fill, from the panel's last report for the session (lib/review.js state), the extension's fill-done tally and the session.
 * @param {{state?: object|null, event?: {filled?: number, left?: number}|null, session?: {stage?: string, stuck?: string}|null}} input
 * @returns {{kind: 'signin'|'done'|'left'|'none', done: number, total: number, count: number, names: string[]}}
 *   signin: a sign-in or sign-up page (the person signs in); done: every required field filled and nothing needed;
 *   left: `count` things left, named when the panel named them; none: nothing could be filled. Counts are required fields.
 */
export function fillOutcome({state = null, event = null, session = null} = {}) {
  const none = {done: 0, total: 0, count: 0, names: []};
  if (state?.account || ACCOUNT_PAGES.includes(state?.page) || session?.stage === 'account' || session?.stuck === 'account') return {kind: 'signin', ...none};
  if (state?.total > 0) {
    const {total, left, done} = formCounts(state);   // the Applying screen's own count (session-summary.js)
    if (state.ready) return {kind: 'done', done, total, count: 0, names: []};
    const one = state.count;   // A98: the panel's one count, which the drawer and the steps say; the raw `left` also counts optional answers
    const named = [state.needs, ...(state.pending?.length ? state.pending : state.missing || [])].filter(name => name && name !== '1');
    const names = [...new Set(named)];
    // Why (owner, A172): the number is the drawer's own list; with nothing listed (a consent, the site's check) the panel's one count stands.
    const listed = openNames(state, {letter: state.letterMissing === true}).length;
    return {kind: 'left', done: one ? one.total - one.left : done, total: one ? one.total : total, count: listed || Math.max(one ? one.left : left, 1), names};
  }
  const filled = Number(event?.filled) || 0, left = Number(event?.left) || 0;
  if (!filled) return {kind: 'none', ...none};
  return left ? {kind: 'left', done: filled, total: filled + left, count: left, names: []} : {kind: 'done', done: filled, total: filled, count: 0, names: []};
}
