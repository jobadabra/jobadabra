// The one list of what a held or closed form still asks the person: the drawer draws it, and its length is the count said anywhere (pages/session-live.js).
// Why (A01, the 0.9.71 retest, via coordinator 27; owner, 19 Dec 2026, "Build it (Recommended)" on the render): the drawer drew the same question twice, from closedQuestions
// (live-card.js) and from the needs list (pages/session-needs.js), each with its own controls, and "Check these 5" sat above 6 rows because agreements were left out of the number.
import {shownQuestion, wholeOf} from './full-question.js';
import {isFileQuestion, isSecretQuestion, keyOf} from './question-filter.js';

const NO_NAME = 'A required field';   // the page's word for a field with no name (extension/page/review-payload.js): nothing can be written to it by name
const UNNAMED = /^(\d+) more fields?$/;   // session-needs.js's marker for fields the page did not name
const clean = label => String(label || '').replace(/^\s*\*\s*|\s*\*\s*$/g, '').trim();
const keysOf = list => new Set((list || []).map(label => keyOf(clean(label))));
const named = (list, key) => (list || []).find(one => keyOf(clean(one?.label)) === key);

/**
 * The finished answers the AI wrote on a form in Ready to send that the person has not read yet, by question: named there ("Read this first"), never asked again.
 * `held`: the application's background; `form`: its report. An outline is not one: it is still theirs to complete. [] for a form anywhere else.
 */
export const readyDrafts = (held, form) => (held?.state !== 'ready_for_review' ? [] : (form?.drafts || []).filter(one => one.outline !== true).map(one => clean(one.label)).filter(Boolean));   // words-ok: our own state, not page knowledge

/** What the drawer's boxes hold now, by question, for the next drawing. An untouched empty box is not an answer: a draft that arrives later still shows (A205); a box the person cleared is kept as cleared by its own keep. */
export const typedIn = answers => Object.fromEntries((answers || []).filter(one => one.value).map(one => [one.question, one.value]));

// The form's own control (extension/page/open-asks.js `asks`), when one answer typed or picked here cannot fill it: several answers, a file, a password, a lone checkbox, a control the app does
// not know, or a list too long to be sent whole. Why (Codex review on #5006): "Languages" was drawn as one choice and written after the first pick, so a run could go on with half an answer.
const PAGE_TYPES = new Set(['file', 'password', 'checkbox', '']);
// Since 21 Dec 2026 (owner, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)") several answers are picked here when the page says each option can be set and read back (`pickable`).
const several = asked => asked?.pickable === true && !!asked.key && asked.options?.length > 1;
const pageOnly = (asked, options) => !!asked && ((asked.multiple === true && !several(asked)) || (PAGE_TYPES.has(asked.type) && !options.length) || options.length === 1 || (options.length > 1 && !asked.options?.length));
// An agreement the form asks as one of several options (radios, Yes/No buttons), whole and findable by key: picked here, the person's own press.
const consentChoice = (asked, options) => asked?.agreement === true && asked.type === 'radio' && asked.chooseable === true && !!asked.key && options.length > 1 && options.length <= 8;
// tick: an agreement, the person's own; page: only the page itself can take it (a file, a secret, an unnamed field, pageOnly); choice: one of the form's own options; several: any of them; text: anything else.
function kindOf(label, {agreed, options, asked}) {
  if (agreed && consentChoice(asked, options)) return 'choice';   // an agreement drawn as Yes/No radios or buttons: the person picks one of the form's own options here (A163)
  if (agreed) return 'tick';
  if (label === NO_NAME || UNNAMED.test(label) || isFileQuestion(label) || isSecretQuestion(label) || pageOnly(asked, options)) return 'page';
  if (several(asked)) return 'several';
  return options.length > 1 ? 'choice' : 'text';
}

// The agreement as the page reported it (extension/page/open-asks.js, lib/review.js `asks`): only one real checkbox of that name whose whole text is known can be ticked in the drawer.
function agreementOf(state, key) {
  const same = (state.asks || []).filter(ask => ask.agreement && keyOf(clean(ask.label)) === key), [one] = same;
  return same.length === 1 && one.type === 'checkbox' && one.key && one.text ? {key: one.key, label: one.label, text: one.text, links: one.links || []} : null;
}

// The consent the page still waits for by the AI's word (`needs`), when the site never marked it required, so no list above holds it. One text may be a cut copy of the other.
// Why (A201, 22 Dec 2026, seen live on 0.9.97): it showed only as a small label drawn over a button, with no box to tick, and the row and the card named the state differently.
const waitedConsents = state => {
  const wanted = keyOf(clean(state.needs));
  return wanted.length < 8 ? [] : (state.asks || []).filter(ask => ask.agreement).map(ask => clean(ask.label)).filter(label => keyOf(label).startsWith(wanted) || keyOf(label).length >= 8 && wanted.startsWith(keyOf(label)));
};

/** Where the nth open question of that label stands on the page: the page's own key of its field (extension/page/open-asks.js, in the form's order), or which of the fields with no name; null: only its label is known.
 * Why (27, 23 Dec 2026): "Finish in live preview" went by the label alone, so it found neither of two fields with one name, and never one with none. */
function placeOf(state, label, nth) {
  if (label === NO_NAME) return {unnamed: nth};
  const key = (state.asks || []).filter(ask => keyOf(clean(ask.label)) === keyOf(label))[nth - 1]?.key;
  return key ? {key} : null;
}

/** One open question's own identity on the page: two of one name are two (the drawer's "the live view stands at this field"). */
export const spotOf = item => (item.place ? JSON.stringify(item.place) : item.label);

/**
 * Pure: `state`: the form's report (lib/review.js) -> [{label, kind: 'text'|'choice'|'several'|'tick'|'page', key: the page's name of a several-choice field, options, suggested, guess, agreement, knockout, personal, unnamed}], each question once, in the form's order.
 * `agreement`: {key, label, text, links: [{text, url}]}, the box and its whole text as the page has it (null: not known whole, so it is read and ticked on the page).
 * A personal choice never carries a suggested answer. [] for a sign-in page or no report.
 */
export function askedItems(state) {
  if (!state || state.account) return [];
  const manual = new Set([...keysOf(state.manual), ...keysOf((state.asks || []).filter(ask => ask.agreement).map(ask => ask.label))]), personal = keysOf(state.personalChoices), knockouts = keysOf(state.knockouts);
  const open = (state.pending || state.missing || []).map(clean).filter(Boolean), times = new Map();
  for (const label of open) times.set(keyOf(label), (times.get(keyOf(label)) || 0) + 1);
  // One label in two lists is one question; one label twice in the same list is two fields (27, 19 Dec 2026). Their label cannot say which is meant, so both are answered in the form.
  const agreements = [...(state.manual || []).map(clean), ...waitedConsents(state)].filter((label, i, all) => label && !times.has(keyOf(label)) && all.findIndex(one => keyOf(one) === keyOf(label)) === i);
  const met = new Map();
  return [...open, ...agreements].map(label => {
    const nth = (met.get(keyOf(label)) || 0) + 1;
    met.set(keyOf(label), nth);
    const key = keyOf(label), twin = times.get(key) > 1, mine = personal.has(key), proposal = mine ? null : named(state.proposals, key);
    const asked = named(state.asks, key), drafted = mine ? '' : named(state.drafts, key)?.text || '', options = asked?.options?.length ? asked.options : named(state.choices, key)?.options || proposal?.options || [];   // `asks` holds the list whole, `choices` its first 60
    const kind = twin ? 'page' : kindOf(label, {agreed: manual.has(key), options, asked});
    const waitsFor = named(state.reasons, key)?.waitsFor || '';   // a permit question held until the form's own place is chosen (A157)
    return {label, shown: shownQuestion(state.full, label), ...(wholeOf(state.full, label) === label ? {} : {whole: wholeOf(state.full, label)}), kind, place: placeOf(state, label, nth), options, ...(waitsFor ? {waitsFor} : {}), ...(several(asked) ? {key: asked.key} : {}), ...(kind === 'choice' && asked?.search ? {search: true} : {}), type: asked?.type || '', suggested: drafted || proposal?.value || '', guess: proposal?.guess === true,
      ...(kind === 'choice' && manual.has(key) ? {consent: true, key: asked.key, ...(options.length === 2 && options.includes(asked.agrees) ? {agrees: asked.agrees, words: asked.text || asked.agrees} : {})} : {}),
      agreement: agreementOf(state, key), knockout: knockouts.has(key), personal: mine, unnamed: Number(label.match(UNNAMED)?.[1]) || 0};
  });
}

/**
 * What is still open on a form, by name: the drawer's "N questions left" (pages/session-live.js) and the "form filled" toast (fill-outcome.js) both count this list (owner, A172: the two must say one number).
 * `drafts`: answers to read, not asked again; `boxes`: fields the open page shows empty; `letter`: a cover letter the form waits on.
 */
export const openNames = (form, {drafts = [], boxes = [], letter = false} = {}) => [...new Set([...askedItems(form).map(one => one.label).filter(label => !drafts.includes(label)), ...boxes, ...(letter ? ['setup:cover-letter'] : [])])];
