// One file changed on two computers since the last carry: the records the app only adds to are joined entry by entry, so neither computer's are lost. Used by carried-files.js.
// Guard: desktop/test/unit/main/carry-two-computers.test.js.
const LISTS = /\.jsonl$|^(sessions|review-states|waiting-answers|learned-words|option-picks|menu-choices|misses|person-changes)\.json$|^data\/linkedin-messages\.json$/;

const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const keyOf = item => (isObject(item) && item.id !== undefined ? `id:${item.id}` : JSON.stringify(item));

// `state.whole` turns false when one value had to give way to the other.
function merge(theirs, mine, state) {
  if (Array.isArray(theirs) && Array.isArray(mine)) {
    const held = new Map(theirs.map(item => [keyOf(item), item]));
    for (const item of mine) held.set(keyOf(item), held.has(keyOf(item)) ? merge(held.get(keyOf(item)), item, state) : item);
    return [...held.values()];
  }
  if (isObject(theirs) && isObject(mine)) return Object.fromEntries([...new Set([...Object.keys(theirs), ...Object.keys(mine)])].map(key => [key, !(key in mine) ? theirs[key] : !(key in theirs) ? mine[key] : merge(theirs[key], mine[key], state)]));
  if (JSON.stringify(theirs) !== JSON.stringify(mine)) state.whole = false;
  return mine;
}

/** -> {text, whole: nothing of either side gave way}, or null when `name` is no such list or a side cannot be read as one. */
export function joined(name, mine, theirs) {
  if (!LISTS.test(name)) return null;
  if (name.endsWith('.jsonl')) {
    const lines = text => text.split('\n').filter(Boolean), had = new Set(lines(theirs));
    return {text: `${[...lines(theirs), ...lines(mine).filter(line => !had.has(line))].join('\n')}\n`, whole: true};
  }
  try {
    const state = {whole: true}, made = merge(JSON.parse(theirs), JSON.parse(mine), state);
    return {text: JSON.stringify(made), whole: state.whole};
  } catch { return null; }
}
