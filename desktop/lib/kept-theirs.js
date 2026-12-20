// What the person did by hand to a hidden form's answers (typed, changed, cleared), kept apart from what a fill put there, so no later fill takes its place. Pure.
// Why (20 Dec 2026, the 70% test; coordinator 27: "what the person typed, changed, ticked or cleared wins over everything"): a kit answer was never looked up in the kept form, so a refill typed
// the kit's "3 months" over the person's "2 months" and filled a field they had cleared.
// An answer of theirs says so in `answer.mine`, the one flag for it. Invariants: only a read made while the form was the person's (`byPerson`) can make an answer theirs or clear it; a page that differs from what is theirs is `overruled` and the one Submit gate sends
// nothing (background-apply-store.js reserve). A cleared field is only ever offered. Guard: desktop/test/guards/safety/person-wins.test.js.

const MAX_BLANKS = 200;
const keyOf = each => `${each.field}\n${each.label}`;
// Only a site's own spacing or case makes the same answer: "1.5" is not "15" and "-" is not an empty field. A mark the site adds or drops holds the form for the person, never sends it (Codex on #5008).
const plain = value => String(value ?? '').normalize('NFC').toLowerCase().replace(/\s+/gu, '');

// A page that differs from what is theirs: their answer stays, and the field says so until the page holds it again.
function compare(kept, each, before) {
  if (plain(each.answer.value) === plain(before?.answer.value)) kept.overruled.delete(each.field); else kept.overruled.add(each.field);
}

// One read answer put into the kept ones.
function take(kept, each, byPerson) {
  const key = keyOf(each), {value} = each.answer, before = kept.answers.get(key), old = before?.answer.value;
  if (!byPerson && (before?.answer.mine || kept.cleared.has(key))) return compare(kept, each, before);
  const changed = before ? old !== value : kept.blanks.has(key);
  kept.overruled.delete(each.field);
  if (value === '') {
    kept.blanks.add(key); kept.answers.delete(key);
    if (byPerson && old) kept.cleared.set(key, {field: each.field, label: each.label});
    return undefined;
  }
  kept.blanks.delete(key); kept.cleared.delete(key);
  // A checked answer read again with the same value keeps its verdict: the next restore asks no AI (markChecked).
  if (before && !changed && (before.checked || before.answer.mine)) return undefined;
  // What the page says of it (live.mjs `ours`): `ours` = still as our fill left it, so a change is our own late fill's; `mine` = no fill of ours shows on it. That last one counts only for a value first seen
  // while the form is theirs: a control of the site's own that we filled may carry no mark either.
  const {mine, ...answer} = each.answer, {ours, ...row} = each, theirs = byPerson && !ours && (changed || (!before && mine === true));
  kept.answers.delete(key);
  kept.answers.set(key, {...row, answer: theirs ? {...answer, mine: true} : answer});
  return undefined;
}

/**
 * The kept answers after one read of the page. `old`: the kept form or null; `read`: the read's answers, blanks included (ready-handoff.js answersFromSnapshot).
 * -> {answers, cleared: [{field, label}], overruled: [field], blanks: [the fields read empty, so a value in one later is new]}. A field first seen with a value is theirs only
 * when the page shows no fill of ours on it: our own late fill is stamped (extension/page/fill-report.js markFilled; fr, 20 Dec 2026).
 */
export function keptTheirs(old, read, {byPerson = false} = {}) {
  const byKey = list => new Map((list || []).map(each => [keyOf(each), each]));
  const kept = {answers: byKey(old?.answers), cleared: byKey(old?.cleared), overruled: new Set(old?.overruled || []), blanks: new Set(old?.blanks || [])};
  const held = read.filter(each => kept.answers.has(keyOf(each)));
  // Every answer gone at once is a page that loaded again, never a person emptying it field by field: the kept ones stay.
  const reloaded = held.length > 1 && held.every(each => each.answer.value === '');
  if (!reloaded) for (const each of read) take(kept, each, byPerson);
  return {answers: [...kept.answers.values()], cleared: [...kept.cleared.values()], overruled: [...kept.overruled], blanks: [...kept.blanks].slice(-MAX_BLANKS)};
}

// An earlier fill's value comes back by itself only when it was judged an ordinary answer. Not judged (no `declares`): the answer call shows it or asks (app-core/src/kept-recheck.js).
const judged = ({answer}) => answer.mine === true || !!answer.declares;
// A declaration left for the person ('held', app-core/src/declared-facts.js) is offered, never filled, like a field they cleared.
const offered = ({answer}) => answer.mine !== true && answer.declares === 'held';
/** A kept form's values for the page (extension/page/fill-theirs.js): [{field, label, value, mine}] and, for a field only to be offered (cleared, or a held declaration), {field, label, cleared: true}. */
export const theirsOf = kept => [...(kept?.answers || []).filter(each => each.answer.value !== '' && each.answer.use !== 'propose' && judged(each))
  .map(each => (offered(each) ? {field: each.field, label: each.label, cleared: true} : {field: each.field, label: each.label, value: each.answer.value, mine: each.answer.mine === true})),
  ...(kept?.cleared || []).map(({field, label}) => ({field, label, cleared: true}))];
