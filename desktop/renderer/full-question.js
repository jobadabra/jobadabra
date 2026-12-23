// The whole wording of a question the app keys by its first 120 characters (lib/review.js): what is shown and what is sent back to the page (A114).
// Why (22 Dec 2026, owner's QA on a long question): the cut text was shown as the whole question, and "Use" sent it back, which matched no field.
// The key stays 120, so answers and reports saved before still match. A key two wordings have shared has none ('' here) and nothing is written for it.
export const KEY_MAX = 120;
/** The longest wording carried beside a key: the extension's own cap (page/required-mark.js, A231). */
export const FULL_MAX = 8000;
const LISTS = ['manual', 'missing', 'pending', 'optional', 'filled', 'knockouts', 'personalChoices'];
const ROWS = ['drafts', 'why', 'proposals', 'choices', 'asks'];

/** `payload`: the panel's report -> {key: whole wording} for every label that reaches the key's length; '' for a key two wordings share. */
export function fullWordings(payload) {
  const labels = [...LISTS.flatMap(list => (Array.isArray(payload?.[list]) ? payload[list] : [])), ...ROWS.flatMap(list => (Array.isArray(payload?.[list]) ? payload[list].map(row => row?.label) : []))];
  const found = new Map();
  for (const label of labels) {
    const whole = String(label || '').slice(0, FULL_MAX);
    if (whole.length < KEY_MAX) continue;   // exactly the key's length counts: it is a question of its own
    const key = whole.slice(0, KEY_MAX), before = found.get(key);
    found.set(key, before === undefined || before === whole ? whole : '');
  }
  return Object.fromEntries(found);
}

/**
 * What a session's report keeps of them, on top of what it kept `before`: {full} when some label reaches the key's length, else nothing.
 * A key that had another wording earlier in this session stays shared: a press made for the first question must never write into the second.
 */
export function fullField(payload, before = {}) {
  const full = {...before};
  for (const [key, whole] of Object.entries(fullWordings(payload))) full[key] = Object.hasOwn(full, key) && full[key] !== whole ? '' : whole;
  return Object.keys(full).length ? {full} : {};
}

// A screen may have trimmed a field's required star off the key it holds.
const bare = text => String(text || '').replace(/^\s*\*\s*|\s*\*\s*$/g, '').trim();
const keyIn = (full, label) => (!full || !label ? undefined : Object.hasOwn(full, label) ? label : Object.keys(full).find(each => bare(each) === label));
/** The whole wording of `label` as `full` knows it, else `label` itself. */
export function wholeOf(full, label) {
  const key = keyIn(full, label);
  if (key === undefined || !full[key]) return label;
  return key === label ? full[key] : bare(full[key]);
}
/** Whether two wordings have shared this key: nothing says which question a press meant. */
export const isShared = (full, label) => full?.[keyIn(full, label)] === '';

/** A question as a screen says it: whole when known; one cut at the key (saved before, or shared by two) ends at a word with "…", never mid-word as if complete. */
export function shownQuestion(full, label) {
  const known = full?.[keyIn(full, label)], whole = wholeOf(full, label);
  return !known && String(whole || '').length === KEY_MAX ? `${whole.replace(/\s+\S*$/, '')}…` : whole;
}
