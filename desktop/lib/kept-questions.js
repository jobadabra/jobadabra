// What the AI said about each question of a session's form, one file per session, so a restored form gives its open questions back as they were (app-core/src/kept-open.js) and a number or date
// the first fill checked is not checked again. Beside the kept form (lib/kept-forms.js, which drops both together); answers and fingerprints of the saved lines, never those lines' text.
// Guard: test/unit/main/kept-forms-questions.test.js.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {matchAnswers, words} from './ready-handoff.js';
import {writePrivate} from './private-file.js';

const MAX_QUESTIONS = 200, SESSION = /^[\w-]{1,64}$/;
const keyOf = each => `${each.field}\n${each.label}`;
const setId = facts => createHash('sha256').update(facts.join('\n')).digest('hex').slice(0, 16);

/** `addressOf`: a job address's identity, '' for none (kept-forms.js). The records in `folder`: note(session, jobUrl, {asked, facts}), of(session, jobUrl) -> [{field, label, answer, facts}], drop(session, records), forget(session), sweep(keepMs). */
export function createKeptQuestions(folder, {addressOf, now = Date.now}) {
  const file = session => (folder && SESSION.test(String(session || '')) ? path.join(folder, `${session}.json`) : '');
  const load = session => { try { return JSON.parse(fs.readFileSync(file(session), 'utf8')); } catch { return null; } };
  const mine = (kept, jobUrl) => kept?.version === 1 && !!addressOf(jobUrl) && addressOf(kept.jobUrl) === addressOf(jobUrl);
  /** Adds what one ask said: a newer word on the same question replaces the older. Each question keeps the saved lines it was asked on (`sets`, each set once). */
  function note(session, jobUrl, {asked, facts}) {
    if (!file(session) || !addressOf(jobUrl) || !asked?.length) return;
    const old = load(session), before = mine(old, jobUrl) ? old : {said: [], sets: {}}, id = setId(facts);
    const said = new Map(before.said.map(each => [keyOf(each), each]));
    for (const {field, label, answer} of asked) { said.delete(keyOf({field, label})); said.set(keyOf({field, label}), {field, label, answer, set: id}); }
    const kept = [...said.values()].slice(-MAX_QUESTIONS), used = new Set(kept.map(each => each.set)), sets = {...before.sets, [id]: facts};
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    writePrivate(file(session), JSON.stringify({version: 1, session, jobUrl, at: now(), said: kept, sets: Object.fromEntries(Object.entries(sets).filter(([each]) => used.has(each)))}));
  }
  function of(session, jobUrl) {
    const kept = load(session);
    return mine(kept, jobUrl) ? kept.said.map(({field, label, answer, set}) => ({field, label, answer, facts: kept.sets[set] || []})) : [];
  }
  /** Drops these records ([{field, label}]) of a session: their questions were never asked, as far as a restore knows. */
  function drop(session, gone) {
    const kept = load(session), away = new Set(gone.map(keyOf));
    if (kept?.version === 1 && away.size) writePrivate(file(session), JSON.stringify({...kept, said: kept.said.filter(each => !away.has(keyOf(each)))}));
  }
  const forget = session => { if (file(session)) fs.rmSync(file(session), {force: true}); };
  /** Drops every record not written to for `keepMs` whose form is not kept either (`held`), or unreadable. */
  function sweep(keepMs, held = () => false) {
    let names = [];
    try { names = fs.readdirSync(folder).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)); } catch { /* nothing kept yet */ }
    for (const session of names) { const kept = load(session); if (!(kept?.version === 1 && (held(session) || now() - kept.at < keepMs))) forget(session); }
  }
  return {note, of, drop, forget, sweep};
}

// The fill report's fixed reason for an answer that is only shown (extension/page/fill-report.js traceChoiceReason).
const OFFERED = 'proposed for you to confirm';
/** Pure: how many answers a fill's report (`trace`) shows as only offered although `said` holds them as ours to type: none in a restore that works. What the person emptied (`emptied`), an agreement, and a group of boxes with one they unticked are right to be offered. */
export function onlyOffered(trace, said, {emptied = [], unticked = false} = {}) {
  const shown = (trace || []).filter(row => row?.reason === OFFERED && !(unticked && row.multiple)), theirs = new Set(emptied.map(each => each.label));
  const ours = new Set(said.filter(({label, answer}) => answer?.use === 'fill' && String(answer.value ?? '') !== '' && !['legal', 'consent'].includes(answer.category) && !theirs.has(label)).map(each => each.label));
  return shown.filter(row => ours.has(row.label)).length;
}

// The extension writes a choice as "radio:<name>" (extension/page/radios.js), the page's own snapshot (ready-fill/live.mjs) as "<name>".
const bareId = each => String(each.field).replace(/^radio:/, '');
const asking = each => words(String(each.label || '').slice(0, 300));   // kept labels are cut at 300 (matchAnswers)
/**
 * Pure: which records and kept answers are about the same question of today's `fields`: -> {same(a, b), recordOf(each, said), current(said)}.
 * The same field with the same words, else the same words when today's form asks them once. recordOf: the newest record of a question, its own field first. current: `said` with one record a question, under today's id.
 * Why (24 Dec 2026, the owner's app.log): they were paired by the exact id. Ashby gives a field a new id at each load, so nothing said before was found and the AI was asked again at every restart.
 * Invariant: words that stand twice on the form (repeated sections) are paired by their id only.
 */
export function pairing(fields) {
  const times = new Map();
  for (const field of fields || []) times.set(asking(field), (times.get(asking(field)) || 0) + 1);
  const alike = (a, b) => asking(a) === asking(b), own = (a, b) => bareId(a) === bareId(b) && alike(a, b), once = each => !!asking(each) && times.get(asking(each)) === 1;
  const recordOf = (each, said) => said.findLast(one => own(one, each)) || (once(each) ? said.findLast(one => alike(one, each)) : undefined);
  const current = said => {
    const today = (fields || []).map(field => [field, recordOf(field, said)]).filter(([, one]) => one), taken = new Set(today.map(([, one]) => one));
    return [...said.filter(one => !taken.has(one) && !once(one)), ...today.map(([field, one]) => ({...one, field: field.field}))];
  };
  return {same: (a, b) => own(a, b) || (alike(a, b) && once(a)), recordOf, current};
}

/** Pure: what is remembered of each of today's `fields` that was asked before: {field: 'same' | 'changed'} ('changed': the page now holds another value than the one said), for the log's reason of a second ask. A guess that was only offered was never checked: left out. */
export function rememberedOf(fields, said, answers) {
  const {recordOf} = pairing(fields), value = each => String(each?.value ?? '').trim();
  return Object.fromEntries((fields || []).map(field => [field, recordOf(field, said)]).filter(([, one]) => one && one.answer?.use !== 'propose').map(([{field}, one]) => {
    const now = answers.find(each => each.field === field);
    return [field, now && value(now) !== value(one.answer) ? 'changed' : 'same'];
  }));
}

/** Pure: a restored form's `found` ({answers, rest}) with what was said about its questions: `open` for the ones left, and no second check for a value the first fill typed itself after its own check. `emptied`: the fields the person emptied, marked on their question. */
export function withQuestions(found, said, emptied = []) {
  const bare = new Set(matchAnswers(emptied.map(each => ({...each, answer: {}})), found.rest).answers.map(({field}) => field));
  const left = matchAnswers(said.map(each => ({...each, answer: {each}})), found.rest).answers;
  const typed = new Map(said.filter(({answer}) => answer?.use === 'fill').map(each => [each.field, each.answer])), same = answer => typed.has(answer.field) && String(typed.get(answer.field).value).trim() === String(answer.value).trim();
  // Why (A80b, 21 Dec 2026): the page's read calls every answer 'normal', so a survey answer (age, gender) was asked again as a possible declaration, and one the AI gave no `declares` was then only offered. It declares nothing (declared-facts.js canDeclare).
  const surveyed = answer => same(answer) && typed.get(answer.field).category === 'demographic';
  return {answers: found.answers.map(({recheck, ...answer}) => (surveyed(answer) ? {...answer, category: 'demographic', proven: typed.get(answer.field).proven} : recheck === undefined || same(answer) ? answer : {...answer, recheck})), rest: found.rest,
    open: left.map(({field, each}) => ({...each, field, label: found.rest.find(asked => asked.field === field)?.label || each.label, answer: each.answer && {...each.answer, field}, ...(bare.has(field) ? {emptied: true} : {})}))};
}
