// The one list of what a held or closed form still asks the person: the drawer draws it, and its length is the count said anywhere (pages/session-live.js).
// Why (A01, the 0.9.71 retest, via coordinator 27; owner, 19 Dec 2026, "Build it (Recommended)" on the render): the drawer drew the same question twice, from closedQuestions
// (live-card.js) and from the needs list (pages/session-needs.js), each with its own controls, and "Check these 5" sat above 6 rows because agreements were left out of the number.
import {isFileQuestion, isSecretQuestion, keyOf} from './question-filter.js';

const UNNAMED = /^(\d+) more fields?$/;   // session-needs.js's marker for fields the page did not name
const clean = label => String(label || '').replace(/^\s*\*\s*|\s*\*\s*$/g, '').trim();
const keysOf = list => new Set((list || []).map(label => keyOf(clean(label))));
const named = (list, key) => (list || []).find(one => keyOf(clean(one?.label)) === key);

// tick: an agreement, the person's own; page: only the page itself can take it (a file, a secret, an unnamed field); choice: the form's own options; text: anything else.
function kindOf(label, {agreed, options}) {
  if (agreed) return 'tick';
  if (UNNAMED.test(label) || isFileQuestion(label) || isSecretQuestion(label)) return 'page';
  return options.length > 1 ? 'choice' : 'text';
}

/**
 * Pure: `state`: the form's report (lib/review.js) -> [{label, kind: 'text'|'choice'|'tick'|'page', options, suggested, guess, agreement, knockout, personal, unnamed}], each question once, in the form's order.
 * `agreement`: {label, text, links: [{text, url}]}, the box's whole text as the page has it (null until the page reports it).
 * A personal choice never carries a suggested answer. [] for a sign-in page or no report.
 */
export function askedItems(state) {
  if (!state || state.account) return [];
  const manual = keysOf(state.manual), personal = keysOf(state.personalChoices), knockouts = keysOf(state.knockouts), seen = new Set();
  return [...(state.pending || state.missing || []), ...(state.manual || [])].map(clean).filter(label => {
    const key = keyOf(label);
    return label && !seen.has(key) && seen.add(key);
  }).map(label => {
    const key = keyOf(label), mine = personal.has(key), proposal = mine ? null : named(state.proposals, key);
    const options = named(state.choices, key)?.options || proposal?.options || [];
    return {label, kind: kindOf(label, {agreed: manual.has(key), options}), options, suggested: proposal?.value || '', guess: proposal?.guess === true,
      agreement: named(state.agreements, key) || null, knockout: knockouts.has(key), personal: mine, unnamed: Number(label.match(UNNAMED)?.[1]) || 0};
  });
}
