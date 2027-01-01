// Which is newer, the person's change here or the value the account's copy kept: a change they made themselves goes with its age in seconds, and is sent once more when theirs there is older (off with the store).
// Contract (agreed with the site's side, 31 Dec 2026; the site does not answer `theirs` yet): an op may carry `age: {field: seconds}`; a result's `theirs: {field: {value, age: seconds | null, locked?}}`
// beside `kept`. No computer's clock is compared with another's. "Theirs is newer" only means: do not push again; nothing is ever written into this computer's store. Guard: test/unit/main/store-age.test.js.
const PERSON_FIELD = {applications: 'stage', matches: 'status'};

/** lib/person-changes.js's {url: fields} under the job's one link key (`keys`: {url: url_key}); two spellings of a job: the later change of each field. */
export function byKey(mine, keys) {
  const out = {};
  for (const [url, fields] of Object.entries(mine)) {
    const key = keys[url];
    if (!key) continue;
    for (const [field, change] of Object.entries(fields)) if (!(out[key]?.[field]?.at >= change.at)) out[key] = {...out[key], [field]: change};
  }
  return out;
}

/** {field: time} for what this op sets that the person themselves set to exactly this value, or null. */
export function personAt(op, changed) {
  const field = PERSON_FIELD[op.table], mine = field && changed?.[op.urlKey]?.[field];
  return mine && op.set?.[field] === mine.value ? {[field]: mine.at} : null;
}

const seconds = (at, now) => Math.max(0, Math.round((now - at) / 1000));
/** The op as it leaves: the age is worked out at each try, so one sent hours later says so. */
export const aged = ({op, at}, now) => (at ? {...op, age: Object.fromEntries(Object.entries(at).map(([field, time]) => [field, seconds(time, now)]))} : op);

/** The one push that follows when the copy kept a value older than the person's own, or of no known age. -> a pending item, or null. */
export function pushAgain(item, result, now, uuid) {
  if (item.again || !item.at) return null;
  const newer = (result.kept || []).filter(field => {
    const theirs = result.theirs?.[field];
    return item.at[field] && theirs && !theirs.locked && (theirs.age === null || seconds(item.at[field], now) < theirs.age);
  });
  if (!newer.length) return null;
  const pick = from => Object.fromEntries(newer.map(field => [field, from(field)]));
  const {table, id, urlKey, set} = item.op;
  return {key: item.key, data: item.data, again: true, at: pick(field => item.at[field]),
    op: {opId: uuid(), table, id: result.id || id, base: result.rev, set: pick(field => set[field]), was: pick(field => result.theirs[field].value), urlKey}};
}
