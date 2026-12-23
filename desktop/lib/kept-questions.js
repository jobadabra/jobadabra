// What the AI said about each question of a session's form, one file per session, so a restored form gives its open questions back as they were (app-core/src/kept-open.js) and a number or date
// the first fill checked is not checked again. Beside the kept form (lib/kept-forms.js, which drops both together); answers and fingerprints of the saved lines, never those lines' text.
// Guard: test/unit/main/kept-forms-questions.test.js.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {matchAnswers} from './ready-handoff.js';
import {writePrivate} from './private-file.js';

const MAX_QUESTIONS = 200, SESSION = /^[\w-]{1,64}$/;
const keyOf = each => `${each.field}\n${each.label}`;
const setId = facts => createHash('sha256').update(facts.join('\n')).digest('hex').slice(0, 16);

/** `addressOf`: a job address's identity, '' for none (kept-forms.js). The records in `folder`: note(session, jobUrl, {asked, facts}), of(session, jobUrl) -> [{field, label, answer, facts}], forget(session), sweep(keepMs). */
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
  const forget = session => { if (file(session)) fs.rmSync(file(session), {force: true}); };
  /** Drops every record not written to for `keepMs` whose form is not kept either (`held`), or unreadable. */
  function sweep(keepMs, held = () => false) {
    let names = [];
    try { names = fs.readdirSync(folder).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)); } catch { /* nothing kept yet */ }
    for (const session of names) { const kept = load(session); if (!(kept?.version === 1 && (held(session) || now() - kept.at < keepMs))) forget(session); }
  }
  return {note, of, forget, sweep};
}

// The fill report's fixed reason for an answer that is only shown (extension/page/fill-report.js traceChoiceReason).
const OFFERED = 'proposed for you to confirm';
/** Pure: how many answers a fill's report (`trace`) shows as only offered although `said` holds them as ours to type: none in a restore that works. What the person emptied (`emptied`), an agreement, and a group of boxes with one they unticked are right to be offered. */
export function onlyOffered(trace, said, {emptied = [], unticked = false} = {}) {
  const shown = (trace || []).filter(row => row?.reason === OFFERED && !(unticked && row.multiple)), theirs = new Set(emptied.map(each => each.label));
  const ours = new Set(said.filter(({label, answer}) => answer?.use === 'fill' && String(answer.value ?? '') !== '' && !['legal', 'consent'].includes(answer.category) && !theirs.has(label)).map(each => each.label));
  return shown.filter(row => ours.has(row.label)).length;
}

// The page's read back loses what the first fill knew. An ordinary answer it had a saved fact for, or had already read as not about the person, is not read again (app-core/src/demographic-check.js).
const proofOf = said => said.proven || (said.fact && said.fact !== 'none' && said.category !== 'demographic' ? 'not personal' : undefined);

/** Pure: a restored form's `found` ({answers, rest}) with what was said about its questions: `open` for the ones left, and no second check for a value the first fill typed itself after its own check. `emptied`: the fields the person emptied, marked on their question. */
export function withQuestions(found, said, emptied = []) {
  const bare = new Set(matchAnswers(emptied.map(each => ({...each, answer: {}})), found.rest).answers.map(({field}) => field));
  const left = matchAnswers(said.map(each => ({...each, answer: {each}})), found.rest).answers;
  const typed = new Map(said.filter(({answer}) => answer?.use === 'fill').map(each => [each.field, each.answer])), same = answer => typed.has(answer.field) && String(typed.get(answer.field).value).trim() === String(answer.value).trim();
  // Why (A80b, 21 Dec 2026): the page's read calls every answer 'normal', so a survey answer (age, gender) was asked again as a possible declaration, and one the AI gave no `declares` was then only offered. It declares nothing (declared-facts.js canDeclare).
  const surveyed = answer => same(answer) && typed.get(answer.field).category === 'demographic';
  return {answers: found.answers.map(({recheck, ...answer}) => (surveyed(answer) ? {...answer, category: 'demographic', proven: typed.get(answer.field).proven} : {...answer, ...(recheck === undefined || same(answer) ? {} : {recheck}), ...(same(answer) && proofOf(typed.get(answer.field)) ? {proven: proofOf(typed.get(answer.field))} : {})})), rest: found.rest,
    open: left.map(({field, each}) => ({...each, field, label: found.rest.find(asked => asked.field === field)?.label || each.label, answer: each.answer && {...each.answer, field}, ...(bare.has(field) ? {emptied: true} : {})}))};
}
