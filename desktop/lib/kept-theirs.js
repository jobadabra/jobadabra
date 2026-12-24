// What the person did by hand to a hidden form's answers (typed, changed, cleared), kept apart from what a fill put there, so no later fill takes its place. Pure.
// Why (20 Dec 2026, the 70% test; coordinator 27: "what the person typed, changed, ticked or cleared wins over everything"): a kit answer was never looked up in the kept form, so a refill typed
// the kit's "3 months" over the person's "2 months" and filled a field they had cleared.
// An answer of theirs says so in `answer.mine`, the one flag for it. Invariants: only a read made while the form was the person's (`byPerson`), or a control the page saw their own hand change (`hand`), can make an answer theirs; only the first can clear one. A cleared field is only ever offered.
// What is theirs counts as in the form only when the page itself was read holding it since the form was last opened (`proven`, as kept-files.js `seen`); until then the one Submit gate sends nothing
// (background-apply-store.js reserve). Why (Codex on #5008, coordinator 27): each sign of a changed answer we did not know (a mark, a reload, a long text) let a send through. Guard: desktop/test/guards/safety/person-wins.test.js.
import {MAX_VALUE} from './ready-handoff.js';
import {keyOf as asKey} from '../renderer/question-filter.js';
// The same list as app-core/src/declared-facts.js APP_WORDS (a copy: desktop/shared is not staged where app-core's tests load this file; app-core/test/our-marks.test.js keeps them equal).
const APP_WORDS = /\((?:new|guess|two answers:[^()]*)\)|❓/i;

const MAX_BLANKS = 200, STAMPED = 160;   // the fill's own stamp holds this much of a value (extension/page/fill-report.js markFilled)
const keyOf = each => `${each.field}\n${each.label}`;
// Only a site's own spacing or case makes the same answer: "1.5" is not "15" and "-" is not an empty field.
const plain = value => String(value ?? '').normalize('NFC').toLowerCase().replace(/\s+/gu, '');

// What is theirs, as the page must hold it: their answers, and '' for a field they cleared.
const owed = kept => [...(kept.answers || []).filter(each => each.answer.mine === true).map(each => ({field: each.field, label: each.label, value: each.answer.value})),
  ...(kept.cleared || []).map(({field, label}) => ({field, label, value: ''}))];

// Is this answer in the page as read? true or false, or null when the page has no such field now (a step already passed): the field with its question, else the one field with that question.
// A value as long as the most we read may be cut, so it is never proven.
function held(each, page) {
  const own = page.filter(one => keyOf(one) === keyOf(each)), alike = each.label ? page.filter(one => one.label === each.label) : [];
  const places = own.length ? own : alike.length === 1 ? alike : [];
  return places.length || alike.length ? places.length > 0 && places.every(one => one.value.length < MAX_VALUE && plain(one.value) === plain(each.value)) : null;
}

const provenBy = (before, theirs, page) => theirs.filter(each => held(each, page) ?? before.has(keyOf(each))).map(keyOf);
/** The one question the Submit gate asks of a kept form: is every answer the person gave, and every field they cleared, proven to be in the page as they left it? */
export const allProven = kept => { const proven = new Set(kept?.proven || []); return owed(kept || {}).every(each => proven.has(keyOf(each))); };

/** The fields whose answer is not proven, by the page's own ids: for the log of a held send, never a word or a value of theirs. */
export const unprovenFields = kept => { const proven = new Set(kept?.proven || []); return owed(kept || {}).filter(each => !proven.has(keyOf(each))).map(each => String(each.field).slice(0, 60)).slice(0, 5); };

// A new entry of ours: with the verdict of an older one of the same question (`older`) that was checked holding the same value, else as read.
function freshEntry(older, row, answer) {
  const checked = older.find(one => (one.checked || one.doubted) && one.answer.value === answer.value);
  if (!checked) return {...row, answer};
  const {draft: _draft, ...verdict} = checked.answer;   // the page's own mark is the last word on it
  return {...checked, ...row, answer: {...verdict, field: row.field, ...(answer.draft ? {draft: answer.draft} : {})}};
}

// The site's own value, nobody's hand on it (live.mjs `untouched`): not kept, the site sets it again; never theirs, so it outranks no saved fact (24 Dec 2026). One already kept as theirs is read as before.
const sitesOwn = (kept, each) => each.untouched === true && !kept.answers.get(keyOf(each))?.answer.mine;

// One read answer put into the kept ones.
function take(kept, each, formTheirs, here) {
  // Why (24 Dec 2026, seen in a real run): the run's own look at a ready form can come before the read of their edit; it kept what they had just typed as an ordinary value, and the later read saw no change. The page knows whose hand it was.
  const byPerson = formTheirs || (each.hand === true && each.answer.value !== '');
  const key = keyOf(each), {value} = each.answer, before = kept.answers.get(key), old = before?.answer.value;
  if (!byPerson && (before?.answer.mine || kept.cleared.has(key))) return undefined;
  const changed = before ? old !== value : kept.blanks.has(key);
  if (value === '') {
    kept.blanks.add(key); kept.answers.delete(key);
    if (byPerson && old) kept.cleared.set(key, {field: each.field, label: each.label});
    return undefined;
  }
  kept.blanks.delete(key); kept.cleared.delete(key);
  // A checked answer read again with the same value keeps its verdict: the next restore asks no AI (markChecked).
  if (before && !changed && (before.checked || before.doubted || before.answer.mine)) {
    const {draft, ...verdict} = before.answer;   // read since ("Keep as is" changes no word): the page's own mark is the last word on it
    if (draft !== each.answer.draft) kept.answers.set(key, {...before, answer: each.answer.draft && !verdict.mine ? {...verdict, draft: each.answer.draft} : verdict});
    return undefined;
  }
  // What the page says of it (live.mjs `ours`): `ours` = still as our fill left it, so a change is our own late fill's (a text longer than the stamp cannot say so, and then it is theirs); `mine` = no fill of ours shows on it. That last one counts only for a value first seen
  // while the form is theirs: a control of the site's own that we filled may carry no mark either.
  const {mine, ...answer} = each.answer, {ours, untouched: _untouched, hand: _hand, ...row} = each, theirs = byPerson && !(ours && value.length <= STAMPED) && (changed || (!before && mine === true));
  // Why (A152, 22 Dec 2026, live): a page that renames its ids at each load left one entry per load for the same question. One entry a question, the newest, which takes over the older one's verdict when the value is the same (24 Dec 2026, the owner's app.log: without it the AI was asked again at every load); the person's own earlier answer is never replaced by ours.
  const older = dropOlder(kept.answers, each, key, here);
  kept.answers.delete(key);
  kept.answers.set(key, theirs ? {...row, answer: {...answer, mine: true}} : freshEntry(older, row, answer));
  return undefined;
}

// One entry a question (A152): an entry under an id this page no longer has goes when the question stands once on it under a new id. Never the person's own, never one whose id is still on the page,
// never a question that stands more than once (repeated sections, "Confirm email"): those are different fields.
// -> the entries it dropped.
function dropOlder(answers, each, key, here) {
  if (!each.label || here.labels.get(each.label) !== 1) return [];
  const older = [...answers].filter(([other, one]) => other !== key && one.label === each.label && !here.fields.has(one.field) && one.answer.mine !== true);
  for (const [other] of older) answers.delete(other);
  return older.map(([, one]) => one);
}

// An answer given in the drawer is kept under the question's words; the page may label the same box differently ("Salary *"). It moves to the page's own words for that very field id, never to
// another box, so the proof looks at the box it was written into. Why (22 Dec 2026, A168, run 50981394878): never proven, every Full automation form with such an answer was held back, and a
// twin box holding the same words could prove it instead. The value stays theirs: a page holding another one still sends nothing.
function rehome(answers, page) {
  const here = new Set(page.map(keyOf));
  for (const [key, one] of [...answers]) {
    if (one.answer.mine !== true || here.has(key) || !asKey(one.label)) continue;
    const homes = new Set(page.filter(each => each.field === one.field && asKey(each.label) === asKey(one.label)).map(each => each.label));
    if (homes.size !== 1) continue;
    const [label] = homes, at = keyOf({field: one.field, label});
    answers.delete(key);
    if (answers.get(at)?.answer.mine !== true) answers.set(at, {...one, label});
  }
}

/**
 * The kept answers after one read of the page. `old`: the kept form or null; `found`: the read's answers, blanks included (ready-handoff.js answersFromSnapshot); `others`: the
 * places it leaves out (otherPlaces). -> {answers, cleared: [{field, label}], proven: [the keys of what is theirs and in the page], blanks: [the fields read empty, so a value in one later is new], emptied: [{field, label}]}. A field first seen with a value is theirs only
 * when the page shows no fill of ours on it: our own late fill is stamped (extension/page/fill-report.js markFilled; fr, 20 Dec 2026).
 */
export function keptTheirs(old, found, {byPerson = false, others = []} = {}) {
  const read = found.map(each => (saysNothing(each) ? {...each, answer: {...each.answer, value: ''}} : each));   // a page an older build typed our mark into: read as empty
  const byKey = list => new Map((list || []).map(each => [keyOf(each), each]));
  const kept = {answers: byKey(old?.answers), cleared: byKey(old?.cleared), blanks: new Set(old?.blanks || [])};
  const emptied = byKey(old?.emptied);   // emptied by hand, whoever the form was with at this read: such a field's answer is only offered after a restart (app-core/src/kept-open.js)
  for (const each of read) if (each.answer.value !== '') emptied.delete(keyOf(each)); else if (each.emptied) emptied.set(keyOf(each), {field: each.field, label: each.label});
  // An empty field takes a kept answer away only when the page says the person emptied it by hand (live.mjs `emptied`). A page that loaded again, or a site that emptied its own field, takes nothing away.
  // Why (#5026, 21 Dec 2026): it was told by counting (more than one answer, all empty), so a person who emptied every field got the old answers back, and one reload of a one-field form lost its answer.
  const unsaid = each => each.answer.value === '' && !each.emptied && kept.answers.has(keyOf(each));
  const labels = new Map(), here = {fields: new Set([...read, ...others].map(one => one.field)), labels};
  for (const one of [...read, ...others]) labels.set(one.label, (labels.get(one.label) || 0) + 1);
  for (const each of read) if (!unsaid(each) && !sitesOwn(kept, each)) take(kept, each, byPerson, here);
  const page = [...found.map(({field, label, answer}) => ({field, label, value: answer.value})), ...others];   // as the page really holds them: a "-" in a field they cleared is not cleared
  rehome(kept.answers, page);
  const answers = [...kept.answers.values()], cleared = [...kept.cleared.values()];
  return {answers, cleared, proven: provenBy(new Set(old?.proven || []), owed({answers, cleared}), page), blanks: [...kept.blanks].slice(-MAX_BLANKS), emptied: [...emptied.values()].slice(-MAX_BLANKS)};
}

// An earlier fill's value comes back by itself only when it was judged an ordinary answer. Not judged (no `declares`): the answer call shows it or asks (app-core/src/kept-recheck.js).
const judged = ({answer, doubted}) => answer.mine === true || (!!answer.declares && !doubted);
// A declaration left for the person ('held', app-core/src/declared-facts.js) is offered, never filled, like a field they cleared.
const offered = ({answer}) => answer.mine !== true && answer.declares === 'held';
const ourMark = each => APP_WORDS.test(String(each.answer.value));
// A value that says nothing: only our mark, or a text of ours with no letter or digit ("—"). The person's own "-" is theirs; one of our marks never is.
const saysNothing = ({answer}) => { const value = String(answer.value ?? ''), bare = !/[\p{L}\p{N}]/u.test(value); return value !== '' && bare && (answer.mine !== true || APP_WORDS.test(value)); };
/** A kept form without the answers that say nothing, whoever stored them: the question is open again. Why (A330, 24 Dec 2026): an older build kept "❓" as a sure answer, and an empty box on the page takes no kept answer away. */
export const withoutMarks = kept => (kept?.answers?.some(saysNothing) ? {...kept, answers: kept.answers.filter(each => !saysNothing(each))} : kept);
/** The fields of a kept form whose value is one of our own marks (A229): never put back on a page. */
export const markedKept = kept => (kept?.answers || []).filter(ourMark).map(each => String(each.label || each.field).slice(0, 80));
/** A kept form's values for the page (extension/page/fill-theirs.js): [{field, label, value, mine, once?}] (once: read only once, by a build before app-core/src/knockout-check.js) and, for a field only to be offered (cleared, or a held declaration), {field, label, cleared: true}. */
export const theirsOf = kept => [...(kept?.answers || []).filter(each => each.answer.value !== '' && !ourMark(each) && each.answer.use !== 'propose' && judged(each))
  .map(each => (offered(each) ? {field: each.field, label: each.label, cleared: true, held: true} : {field: each.field, label: each.label, value: each.answer.value, mine: each.answer.mine === true, ...(each.answer.draft ? {draft: each.answer.draft} : {}), ...(each.answer.mine !== true && each.answer.declares === 'none' ? {once: true} : {})})),
  ...(kept?.cleared || []).map(({field, label}) => ({field, label, cleared: true}))];
