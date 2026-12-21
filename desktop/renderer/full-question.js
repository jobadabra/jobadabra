// The whole wording of a question the app keys by its first 120 characters (lib/review.js): what is shown and what is sent back to the page (A114).
// Why (22 Dec 2026, owner's QA on a long question): the cut text was shown as the whole question, and "Use" sent it back, which matched no field.
// The key stays 120, so answers and reports saved before still match. Two questions with the same 120 characters have no one full wording: neither gets it.
export const KEY_MAX = 120;
/** The longest wording carried beside a key: the extension's own cap (page/review-payload.js). */
export const FULL_MAX = 500;
const LISTS = ['manual', 'missing', 'pending', 'optional', 'filled', 'knockouts', 'personalChoices'];
const ROWS = ['drafts', 'why', 'proposals', 'choices', 'asks'];

/** `payload`: the panel's report -> {key: whole wording} for every label longer than its key, without the keys two wordings share. */
export function fullWordings(payload) {
  const labels = [...LISTS.flatMap(list => (Array.isArray(payload?.[list]) ? payload[list] : [])), ...ROWS.flatMap(list => (Array.isArray(payload?.[list]) ? payload[list].map(row => row?.label) : []))];
  const found = new Map();
  for (const label of labels) {
    const whole = String(label || '').slice(0, FULL_MAX);
    if (whole.length <= KEY_MAX) continue;
    const key = whole.slice(0, KEY_MAX), before = found.get(key);
    found.set(key, before === undefined || before === whole ? whole : '');
  }
  return Object.fromEntries([...found].filter(([, whole]) => whole));
}

/** What a report keeps of them: {full} when some label is longer than its key, else nothing. */
export function fullField(payload) {
  const full = fullWordings(payload);
  return Object.keys(full).length ? {full} : {};
}

// A screen may have trimmed a field's required star off the key it holds.
const bare = text => String(text || '').replace(/^\s*\*\s*|\s*\*\s*$/g, '').trim();
/** The whole wording of `label` as `full` knows it, else `label` itself. */
export function wholeOf(full, label) {
  if (!full || !label) return label;
  if (Object.hasOwn(full, label)) return full[label];
  const key = Object.keys(full).find(each => bare(each) === label);
  return key ? bare(full[key]) : label;
}

/** A question as a screen says it: whole when known; one cut at the key (saved before, or shared by two) ends at a word with "…", never mid-word as if complete. */
export function shownQuestion(full, label) {
  const whole = wholeOf(full, label);
  return String(whole || '').length === KEY_MAX ? `${whole.replace(/\s+\S*$/, '')}…` : whole;
}
