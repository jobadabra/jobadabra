// One file changed on two computers since the last carry: the records the app only adds to are joined entry by entry against what both held then, so neither
// computer's additions are lost and nothing either removed comes back. Used by carried-files.js and carry.js.
// Invariants: what is remembered of a list is hashes of its entries, never their words: a removed entry is nowhere in the book. Guard: desktop/test/unit/main/carry-two-computers.test.js.
import crypto from 'node:crypto';

const LISTS = /\.jsonl$|^(sessions|review-states|waiting-answers|learned-words|option-picks|menu-choices|misses|person-changes)\.json$|^data\/linkedin-messages\.json$/;

const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const hash = value => crypto.createHash('sha256').update(value).digest('hex').slice(0, 16);
const lines = text => text.split('\n').filter(Boolean);

/** A value as a map of its entries by name: a list's by their id or whole words, an object's by key; null for a plain value. */
function entries(value) {
  if (Array.isArray(value)) return new Map(value.map(item => [isObject(item) && item.id !== undefined ? `id:${item.id}` : JSON.stringify(item), item]));
  return isObject(value) ? new Map(Object.entries(value)) : null;
}

const shape = value => { const held = entries(value); return held ? Object.fromEntries([...held].map(([name, item]) => [hash(name), shape(item)])) : hash(JSON.stringify(value) ?? ''); };

const parsed = (name, text) => (name.endsWith('.jsonl') ? lines(text) : JSON.parse(text));

/** What to remember of a list both sides now hold, or null when `name` is no such list or cannot be read as one. */
export function remembered(name, text) {
  if (!LISTS.test(name)) return null;
  try { return shape(parsed(name, text)); } catch { return null; }
}

// `was`: the same value's shape at the last carry. An entry it knew and one side lacks was removed there. `state.whole` turns false when one value had to give way to the other.
function merge(theirs, mine, was, state) {
  const a = entries(theirs), b = entries(mine), base = isObject(was) ? was : {};
  if (a && b && Array.isArray(theirs) === Array.isArray(mine)) {
    const made = [];
    for (const name of new Set([...a.keys(), ...b.keys()])) {
      const knew = Object.hasOwn(base, hash(name));
      if (a.has(name) && b.has(name)) made.push([name, merge(a.get(name), b.get(name), base[hash(name)], state)]);
      else if (!knew) made.push([name, a.has(name) ? a.get(name) : b.get(name)]);
    }
    return Array.isArray(theirs) ? made.map(([, item]) => item) : Object.fromEntries(made);
  }
  if (JSON.stringify(theirs) === JSON.stringify(mine)) return mine;
  if (was === hash(JSON.stringify(mine) ?? '')) return theirs;
  if (was !== hash(JSON.stringify(theirs) ?? '')) state.whole = false;
  return mine;
}

/** -> {text, whole: nothing of either side gave way}, or null when `name` is no such list or a side cannot be read as one. */
export function joined(name, mine, theirs, was) {
  if (!LISTS.test(name)) return null;
  try {
    const state = {whole: true}, made = merge(parsed(name, theirs), parsed(name, mine), was, state);
    return {text: name.endsWith('.jsonl') ? made.map(line => `${line}\n`).join('') : JSON.stringify(made), whole: state.whole};
  } catch { return null; }
}
