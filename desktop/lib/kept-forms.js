// A filled background form kept on disk, one file per session, so an app or browser restart reopens it with the same answers and no AI: the form's first address,
// the page's cookies and the answers of every step it passed. Why (owner, 18 Dec 2026, via coordinator 27: "Can't we keep the session somehow on the disk so that we
// don't need to open a new browser tab from scratch, but it's easily restorable in the final state... also after a long time"; design (a) approved): a restart closed
// 8 filled forms and every answer was lost. Kept in the app's own folder (as the hidden browser's profile keeps its cookies), never in the store or Notion; a LinkedIn
// page's cookies are never kept (that session lives in the Keychain only). The cookies are a sign-in (review of #4853): sealed with the Keychain-held key the app's
// saved tokens use (lib/storage.js seal), never written in the clear, none kept where nothing can seal them; and kept a day at most, then
// removed from the file. The answers and the address stay 30 days, and a form reopened later may ask its site's sign-in again. Guard: test/unit/main/kept-forms.test.js.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {answersFromSnapshot, matchAnswers, nightOf, otherPlaces, pageKey} from './ready-handoff.js';
import {addressKey, formUrl} from './form-address.js';
import {markedSession} from './session-tab.js';
import {linkedinAddress} from './submit-proof.js';
import {writePrivate} from './private-file.js';
import {boxesProven, keptBoxes, provenBoxes} from './kept-boxes.js';
import {allProven, keptTheirs, markedKept, theirsOf, unprovenFields, withoutMarks} from './kept-theirs.js';
import {log as appLog} from './log.js';
import {createKeptDrafts} from './kept-drafts.js';
import {createKeptFiles} from './kept-files.js';
import {createKeptQuestions, onlyOffered, pairing, rememberedOf, withQuestions} from './kept-questions.js';
import {withoutSecrets} from './kept-secrets.js';
import {isPermit} from './placeless-permits.js';
import {keyOf as asKey} from '../renderer/question-filter.js';
import {sameQuestion} from './same-question.js';
import {reliability} from './reliability-records.js';

export const KEEP_DAYS = 30;   // a form kept longer is dropped: its posting and its sign-in are most likely gone
const SETTLED_MS = 10 * 60 * 1000;   // nobody typed in the form for this long
const DAY_MS = 24 * 60 * 60 * 1000, COOKIE_MS = DAY_MS, MAX_ANSWERS = 200;
const SESSION = /^[\w-]{1,64}$/;
/** The cookie fields Network.setCookies takes (getCookies adds read-only ones it refuses). */
export const settable = cookies => (cookies || []).map(({name, value, domain, path: at, secure, httpOnly, sameSite, expires}) =>
  ({name, value, domain, path: at, secure, httpOnly, ...(sameSite ? {sameSite} : {}), ...(expires > 0 ? {expires} : {})}));
const keyOf = answer => `${answer.field}\n${answer.label}`;

// An answer given back, with the saved lines it was asked on, so a line changed since is judged against it (app-core/src/kept-open.js). A permit's answer is the work table's, never a line's.
const restedOn = (answer, record) => (record?.answer && !answer.mine && !answer.permit && answer.value ? {...answer, facts: record.facts, asked: {label: record.label, answer: record.answer}} : answer);
// Our own answer that is not to be trusted: marked so before (`doubted`), or one to type while the newest word on its question is another value only offered (an older build typed it back: A328).
const inDoubt = (each, record) => !each.answer.mine && (each.doubted === true || (each.answer.use === 'fill' && record?.answer?.use === 'propose' && !!plainText(record.answer.value) && plainText(record.answer.value) !== plainText(each.answer.value)));
// Is a kept field's label this question? Either may be cut: the page's reading at LABEL, a form's report at 120 (app-core/src/same-question.js). Two whole questions that only begin alike are two.
// Why (24 Dec 2026, review of #5419): the drawer sends the whole question, and an answer to a long one was held nowhere.
const LABEL = 300;   // ready-handoff.js answersFromSnapshot
const isAsked = (label, question) => [question, String(question).slice(0, LABEL)].some(text => asKey(label) === asKey(text)) || sameQuestion(label, question) || sameQuestion(question, label);
const plainText = value => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const sameJob = (kept, jobUrl) => !!addressKey(jobUrl) && addressKey(kept?.jobUrl) === addressKey(jobUrl);

/**
 * Pure: the next kept form from the last one (or null) and a fresh read of its tab (live.mjs handoffOf). The answers add up across a form's steps, a newer value for
 * the same field and question replacing the older, and a captured blank removing it; what the person did by hand (`byPerson`: the form was theirs at this read) is kept apart (kept-theirs.js). The first address read is where a reopened form starts. A LinkedIn page keeps no cookies.
 */
export function merged(old, {session, jobUrl, handoff, byPerson = false}, at) {
  const page = String(handoff?.url || '');
  const read = handoff?.snapshot?.fields, {answers, cleared, proven, blanks, emptied} = keptTheirs(old, answersFromSnapshot(read, {includeClears: true}), {byPerson, others: otherPlaces(read)});
  const boxes = keptBoxes(old?.boxes, handoff?.snapshot, {byPerson});
  const linkedin = linkedinAddress(jobUrl) || linkedinAddress(page) || linkedinAddress(old?.start);
  // Older builds still read addresses on a rollback. This build only trusts the complete URLs in pages.
  return {version: 1, session, jobUrl, start: old?.start || page, since: old?.since ?? at, at,
    addresses: [...new Set([...(old?.addresses || []), pageKey(page)].filter(Boolean))],
    pages: [...new Set([...(old?.pages || []), addressKey(page)].filter(Boolean))],
    cookies: linkedin ? [] : settable(handoff?.storage?.cookies), answers: answers.slice(-MAX_ANSWERS), cleared: cleared.slice(-MAX_ANSWERS), ...(old?.dropped ? {dropped: old.dropped} : {}), ...(old?.handed ? {handed: old.handed} : {}), proven: [...proven, ...provenBoxes(old?.proven, boxes, handoff?.snapshot)], blanks, emptied, ...(old?.lost || [...answers.slice(0, -MAX_ANSWERS).filter(each => each.answer.mine), ...cleared.slice(0, -MAX_ANSWERS)].length ? {lost: true} : {}), boxes};
}

/**
 * The kept forms in `folder`: save(session, jobUrl, handoff), read(session), forget(session), sweep(), answersFor(url, fields) for the fill's ask, keptAnswers(sessionOrUrl),
 * markChecked(url, checked) for the verdicts of the restored dates and numbers (app-core/src/kept-recheck.js).
 * `seal`/`unseal` (lib/storage.js): the cookies go to disk only sealed; without them no cookie is kept.
 */
export function createKeptForms(folder, {now = Date.now, seal = null, unseal = null, permit = () => false, handOver = null} = {}) {
  const file = session => (folder && SESSION.test(String(session || '')) ? path.join(folder, `${session}.json`) : '');
  const questions = createKeptQuestions(folder && path.join(folder, 'questions'), {addressOf: addressKey, now});   // what the AI said about each question, the open ones too
  const files = createKeptFiles(folder && path.join(folder, 'files'), {addressOf: addressKey, now});   // the files the person chose by hand
  const drafts = createKeptDrafts(folder && path.join(folder, 'drafts'), {now});   // what they picked or typed in the drawer and nothing has taken yet
  const afterCheck = createKeptDrafts(folder && path.join(folder, 'after-check'), {now});   // what they answered while a site's check stood (lib/after-check-answers.js)
  const fresh = kept => kept?.version === 1 && now() - kept.at < KEEP_DAYS * DAY_MS;
  const onDisk = session => { try { return JSON.parse(fs.readFileSync(file(session), 'utf8')); } catch { return null; } };
  const load = session => withoutMarks(withoutSecrets(onDisk(session)));   // our own mark for an open question is no answer (A330); a code or a check's answer is never given back, nor written (lib/kept-secrets.js)
  const signedIn = kept => now() - (kept.cookiesAt ?? kept.at) < COOKIE_MS;
  const opened = kept => { try { return kept.sealed && unseal && signedIn(kept) ? JSON.parse(unseal(kept.sealed)) : []; } catch { return []; } };
  // A sign-in older than a day leaves the file as soon as it is read, not only at the next sweep (review of #4853).
  const stale = (session, kept) => { if (fresh(kept) && kept.sealed && !signedIn(kept)) write(session, {...kept, sealed: ''}); return kept; };
  const read = session => { const kept = stale(session, load(session)); return fresh(kept) ? {...kept, sealed: undefined, cookies: opened(kept)} : null; };
  const sessions = () => { try { return fs.readdirSync(folder).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)); } catch { return []; } };
  // A kept form whose file is there but cannot be read: what the person did in it is unknown, so the form that replaces it carries `lost` and is never sent by itself.
  const unread = session => !!file(session) && fs.existsSync(file(session)) && load(session)?.version !== 1;
  // The file slots of this read (kept-files.js emptied): one the person emptied is held from now on.
  const notePage = (session, jobUrl, handoff, byPerson) => files.emptied(session, jobUrl, handoff?.snapshot?.files, {byPerson});
  function save(session, jobUrl, handoff, {byPerson = false} = {}) {
    if (!file(session) || !handoff?.url) return null;
    const old = read(session);
    const previous = old?.session === session && sameJob(old, jobUrl) ? old : null;
    notePage(session, jobUrl, handoff, byPerson);
    const lost = unread(session), next = {...merged(previous, {session, jobUrl, handoff, byPerson}, now()), ...(lost ? {lost} : {})};
    write(session, {...next, cookies: undefined, sealed: next.cookies.length && seal ? seal(JSON.stringify(next.cookies)) : ''});
    return seal ? next : {...next, cookies: []};
  }
  // Why (A118, owner, 22 Dec 2026: "Yes, with both changes"): a form our servers filled could only be opened in the person's browser. Its hand-off's fields are the last page's only, so the night's own
  // answers for the earlier steps are kept beside them, and the form starts again from the job's address. Never a LinkedIn job (its session stays in the Keychain).
  /** Keeps a form our server filled (the site's hand-off: {url, storage, snapshot, night}) as this session's kept form. -> the kept form, or null (nothing to fill from, or it cannot be kept). */
  function saveServed(session, jobUrl, handoff) {
    if (linkedinAddress(jobUrl) || !save(session, jobUrl, handoff)) return null;
    const saved = load(session), held = new Set(saved.answers.map(keyOf)), earlier = nightOf(handoff.night).answers.filter(each => !held.has(keyOf(each)));
    const next = {...saved, start: jobUrl, addresses: [...new Set([...saved.addresses, pageKey(jobUrl)])], pages: [...new Set([...saved.pages, addressKey(jobUrl)])], answers: [...earlier, ...saved.answers].slice(-MAX_ANSWERS)};
    if (!next.answers.length) { forget(session); return null; }
    write(session, next);
    return read(session);
  }
  const savedAt = session => { const kept = load(session); return fresh(kept) ? kept.at : null; };
  /** Apply a manual read to the same known form and checkpoint. Preserves the original cookie capture time. */
  function saveEdit(session, handoff, previousAt) {
    const kept = load(session), key = addressKey(handoff?.url);
    if (!fresh(kept) || kept.session !== session || kept.at !== previousAt || !Array.isArray(kept.answers) || !key) return null;
    const marked = markedSession(handoff.url);
    if ((marked && marked !== session) || ![kept.start, ...(kept.pages || [])].some(page => addressKey(page) === key)) return null;
    notePage(session, kept.jobUrl, handoff, true);
    const next = merged(kept, {session, jobUrl: kept.jobUrl, handoff, byPerson: true}, now());
    const said = ({answer}) => `${answer.draft || ''}\n${answer.value}`, before = new Map(kept.answers.map(answer => [keyOf(answer), said(answer)]));   // a draft that was read is a change too
    if (before.size === next.answers.length && next.answers.every(answer => before.get(keyOf(answer)) === said(answer)) &&
      ['boxes', 'cleared', 'emptied', 'proven'].every(part => JSON.stringify(next[part]) === JSON.stringify(kept[part] || []))) return null;
    return write(session, {...kept, at: next.at, answers: next.answers, cleared: next.cleared, proven: next.proven, ...(next.lost ? {lost: true} : {}), blanks: next.blanks, emptied: next.emptied, boxes: next.boxes, cookiesAt: kept.cookiesAt ?? kept.at}) === 'saved' ? next.at : null;
  }
  function write(session, next) {
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    return writePrivate(file(session), JSON.stringify(withoutSecrets(next)));   // 0600, whole or not at all: a quit mid-write never leaves half a file
  }
  // The person's own answers of a form not handed over yet (lib/own-answers.js), each once: a changed one again.
  const markOf = ({label, answer}) => createHash('sha256').update(`${label}\n${answer.value}`).digest('hex').slice(0, 16);
  const notHanded = kept => (kept?.answers || []).filter(each => each.answer?.mine === true && !each.answer.permit && each.label && each.answer.value && !permit(each.label) && !(kept.handed || []).includes(markOf(each)));
  function handOwn(session, {keep = true} = {}) {
    const kept = handOver && file(session) ? load(session) : null, theirs = notHanded(kept);
    if (!theirs.length) return;
    handOver(theirs.map(({label, answer}) => ({label, value: answer.value})), {url: kept.jobUrl});
    if (keep) write(session, {...kept, handed: [...(kept.handed || []), ...theirs.map(markOf)].slice(-MAX_ANSWERS)});
  }
  const owing = new Set();   // forms that ended while their answers could not be written: dropped as soon as they can
  const tryHand = (session, how) => { try { handOwn(session, how); return true; } catch (error) { appLog('answers', "a form's own answers could not be handed over", {error: String(error?.message || error).slice(0, 120)}); return false; } };
  /** Hands over what the person answered on every kept form nobody has touched for SETTLED_MS: a half-typed answer is not one. A form that fails keeps its answers for the next time. */
  function handAll() {
    for (const session of [...owing]) forget(session);
    for (const session of sessions()) if (now() - (load(session)?.at ?? now()) >= SETTLED_MS) tryHand(session);
  }
  /** Drops a session's kept form, with the files the person chose for it unless `keepFiles` (the job may start again: kept-files.js adopt). */
  // Why (24 Dec 2026): the person's answers go to the check first; when they cannot be written the form stays until they can (handAll).
  function forget(session, {keepFiles = false} = {}) {
    if (!tryHand(session, {keep: false})) { owing.add(session); return; }
    owing.delete(session);
    questions.forget(session);
    if (!keepFiles) { files.forget(session); drafts.forget(session); afterCheck.forget(session); }
    if (file(session)) fs.rmSync(file(session), {force: true});
  }
  /** Drops every kept form older than KEEP_DAYS, or unreadable, and removes the cookies of one older than a day and any code an older version kept. -> how many were dropped. */
  function sweep() {
    // Why (20 Dec 2026, found by fa): a file chosen 30 days ago went while its form, saved again since, was still kept, and the reopened form would have taken the kit's CV instead.
    const held = session => fresh(load(session));
    questions.sweep(KEEP_DAYS * DAY_MS, held); files.sweep(KEEP_DAYS * DAY_MS, held); drafts.sweep(KEEP_DAYS * DAY_MS, held); afterCheck.sweep(KEEP_DAYS * DAY_MS, held);
    for (const session of sessions()) { const was = onDisk(session), kept = withoutSecrets(was); if (kept !== was) write(session, kept); stale(session, kept); }
    return sessions().filter(session => !fresh(load(session))).map(session => forget(session, {keepFiles: true})).length;
  }
  // A later capture in an older session must never outrank a newer session. Ties provide no order.
  function byJob(key) {
    if (!key) return null;
    const candidates = sessions().map(load).filter(kept => kept?.version === 1 && addressKey(kept.jobUrl) === key);
    candidates.sort((a, b) => b.since - a.since);
    const [newest, previous] = candidates;
    return fresh(newest) && Number.isFinite(newest.since) && (!previous || newest.since > previous.since) ? newest : null;
  }
  /** Match a named session on its own page and known job. A page that names no session gets the newest form of its address only when the caller says it is that very job:
   * one job's posting can be the form another job uses too, so an address alone proves no job (#4905). */
  function keptOf(url, jobUrl) {
    const key = addressKey(url), session = markedSession(url);
    if (!key) return null;
    const kept = session ? load(session) : byJob(key);
    if (!fresh(kept)) return null;
    if ((!session || jobUrl) && !sameJob(kept, jobUrl)) return null;
    // Legacy path-only addresses cannot prove page identity. The full start and job URL on those files still can.
    if (session && (kept.session !== session || ![kept.jobUrl, formUrl(kept.jobUrl), kept.start, ...(kept.pages || [])].some(page => addressKey(page) === key))) return null;
    return Array.isArray(kept.answers) ? kept : null;
  }
  // Why (#4933, owner: "Re-check dates/numbers" and "Check once, then trust"): a captured value needs one meaning check. Its `recheck` key returns the verdict to that answer,
  // and both the read and verdict use the same session, page and known job identity so one form cannot update a different job's saved answer.
  // Why (owner, 21 Dec 2026: the code answers permit questions from the person's one table): an answer kept from before is asked once more, as one read only once, so the table answers it.
  // Only a permit or sponsorship question (`permit`, lib/placeless-permits.js isPermit); `tabled` says it was. What the person answered themselves is never asked.
  const again = each => !each.tabled && !each.answer.mine && each.answer.declares === 'settled' && permit(each.label);
  // Why (22 Dec 2026, met live on 0.9.87): one read while the question was left for the person ('held') was given back as it was and never put to the table. It is asked too, and only proposed if that check fails.
  const left = each => !each.tabled && !each.answer.mine && each.answer.declares === 'held' && permit(each.label);
  const answerAgain = answer => ({...answer, declares: 'none', permit: true, ...(answer.declares === 'held' ? {use: 'propose'} : {})});
  const reread = (kept, asks = again) => (kept?.answers?.some(asks) ? {...kept, answers: kept.answers.map(each => (asks(each) ? {...each, checked: undefined, answer: answerAgain(each.answer)} : each))} : kept);
  function answersFor(url, fields, jobUrl) {
    const before = keptOf(url, jobUrl), said = before ? questions.of(before.session, before.jobUrl) : [], {same, recordOf, current} = pairing(fields);
    const readingOf = each => recordOf(each, said)?.answer?.permit_read;   // how the first fill read a permit question: the table answers it again with no AI (app-core/src/work-answer.js settledAgain)
    // One the table answered before is put to it again when its reading is kept: no AI, and a permit changed since gives today's answer.
    const asksAgain = each => again(each) || left(each) || (!!each.tabled && !each.answer.mine && !!readingOf(each));
    const kept = reread(before, asksAgain);
    if (!kept?.answers.length && !said.length) return null;   // a form left with every question open still has those (Codex on #4984)
    const held = before.answers, asks = held.filter(asksAgain), reading = each => { const read = asks.some(one => keyOf(one) === keyOf(each)) && readingOf(each); return read ? {permit_read: read} : {}; };
    const found = matchAnswers(kept.answers.map(each => (each.answer.mine ? each : {...each, answer: {...each.answer, key: keyOf(each), ...(inDoubt(each, recordOf(each, said)) ? {doubt: true} : {}), ...(each.checked ? {} : {recheck: keyOf(each), ...reading(each)})}})), fields);
    const unplaced = each => !held.some(one => same(one, each)) && !!each.answer && again(each);   // one not on the page is filled again from this record (app-core/src/kept-open.js), so it is asked first
    const trusted = said.filter(each => !asks.some(one => same(one, each)) && !unplaced(each));   // what was said of it before is no check of it
    const back = withQuestions(found, current(trusted), [...(kept.emptied || []), ...(kept.cleared || [])]);
    const anew = fields.filter(field => (kept.dropped || []).some(one => asKey(one.label) === asKey(field.label)) && back.rest.some(one => one.field === field.field)).map(field => field.field);   // left open when the AI cannot answer (app-core/src/answer-route.js)
    return {...back, ...(anew.length ? {anew} : {}), answers: back.answers.map(each => restedOn(each, recordOf({field: each.field, label: fields.find(one => one.field === each.field)?.label}, said))), seen: rememberedOf(fields, said, found.answers)};
  }
  // Why (A329, 24 Dec 2026, the owner's app): an answer dropped because its fact changed was reported as lost ("Continue an application is broken"). It is asked again on purpose (`dropped`, `doubted`).
  /** How many of our own answers a finished fill (`run`: {pageUrl, trace}) of a restored form only offered (kept-questions.js onlyOffered); 0 for a first fill. */
  function offeredAgain(run, jobUrl) {
    const kept = keptOf(run?.pageUrl, jobUrl);
    return kept ? onlyOffered(run.trace, questions.of(kept.session, kept.jobUrl), {emptied: [...(kept.emptied || []), ...(kept.cleared || []), ...(kept.dropped || []), ...kept.answers.filter(each => each.doubted)], unticked: (kept.boxes || []).some(box => !box.given && box.checked === false)}) : 0;
  }
  /** Keeps what one answer call said ({asked, facts}: app-core/src/answer-route.js onAsked) for the session the page's mark names; a page with no mark keeps nothing. */
  const noteAsked = (url, said, jobUrl) => questions.note(markedSession(url), jobUrl, said);
  /** The questions our server left open on a form kept here (lib/ready-handoff.js openOf), each with its place: an answer the person gives in the app then has a field to go into (answerMine). */
  const noteOpen = (session, jobUrl, open) => questions.note(session, jobUrl, {asked: (open || []).filter(each => each.field).map(({field, label}) => ({field, label, answer: null})), facts: []});
  /** Marks these kept answers (their keys) as resting on a saved line that changed, until a verdict is kept. */
  function markDoubted(url, keys, jobUrl) {
    const kept = keptOf(url, jobUrl), hit = each => !each.answer.mine && !each.doubted && keys.includes(keyOf(each));
    if (kept?.answers.some(hit)) write(kept.session, {...kept, answers: kept.answers.map(each => (hit(each) ? {...each, doubted: true} : each))});
  }
  /** Keeps the answer call's verdicts [{key, answer, drop?}] (key: the one answersFor gave) on those kept answers, marked checked; `drop`: its saved fact changed and the AI says another, so the old one goes. -> how many were kept. */
  function markChecked(url, checked, jobUrl) {
    const kept = keptOf(url, jobUrl);
    if (!kept) return 0;
    let count = 0;
    const gone = kept.answers.filter(each => !each.answer.mine && (checked || []).some(item => item.drop && item.key === keyOf(each)));
    const answers = kept.answers.filter(each => !gone.includes(each)).map(each => {
      const verdict = (checked || []).find(item => item.key === keyOf(each));
      if (!verdict?.answer || each.answer.mine) return each;   // the person's own, given while the check ran, is never replaced
      count += 1;
      return {...each, doubted: undefined, answer: {...verdict.answer, field: each.field, recheck: undefined, key: undefined}, checked: true, ...(permit(each.label) && verdict.answer.computed === 'work_table' ? {tabled: true} : {})};
    });
    if (gone.length) appLog('answers', `${gone.length} answer(s) asked again because Your details changed`, {session: kept.session, count: gone.length});
    if (count || gone.length) write(kept.session, {...kept, answers, ...(gone.length ? {dropped: droppedWith(kept, gone)} : {})});
    return count + gone.length;
  }
  /**
   * Keeps an answer the person gave in the app to a question of a form that is closed, for that form alone: the next fill types it as theirs. For a question whose answer is no fact for other jobs (lib/placeless-permits.js).
   * -> true when the form is kept and has exactly this question.
   */
  function answerMine(session, question, value) {
    const kept = load(session), same = each => isAsked(each.label, question);
    if (!fresh(kept) || !Array.isArray(kept.answers) || !value) return false;
    const fields = [...new Map([...kept.answers, ...questions.of(session, kept.jobUrl)].filter(same).map(each => [each.field, each])).values()];
    if (fields.length !== 1) return false;
    const {field, label} = fields[0], answer = {field, value: String(value), confidence: 'high', note: '', category: 'normal', use: 'fill', fact: 'none', link_box: 'none', mine: true};
    return write(session, {...kept, answers: [...kept.answers.filter(each => !same(each)), {field, label, answer}], cleared: (kept.cleared || []).filter(each => !same(each))}) === 'saved';
  }
  /** One job's kept form, by its session id or its job address: {session, start, answers}, or null. Also "Fill it again" on a closed page reads it. */
  function keptAnswers(sessionOrUrl) {
    const kept = read(sessionOrUrl) || byJob(addressKey(sessionOrUrl));
    return kept ? {session: kept.session, start: kept.start, answers: kept.answers} : null;
  }
  // One job's kept form as it is on disk, by its session id or its job address; and what the AI said about its questions. For lib/changed-facts.js.
  const formOf = sessionOrUrl => read(sessionOrUrl) || byJob(addressKey(sessionOrUrl));
  const saidOf = (session, jobUrl) => questions.of(session, jobUrl);
  /** Drops `gone` (answers of this form, never the person's own) with what was said about their questions, so they are asked as if for the first time; `dropped` remembers them for the job's kit. -> how many. */
  const droppedWith = (kept, gone) => [...(kept.dropped || []), ...gone.map(({label, answer}) => ({label, value: answer.value}))].slice(-MAX_ANSWERS);
  function dropAnswers(session, gone) {
    const kept = load(session), away = new Set(gone.filter(each => each.answer.mine !== true).map(keyOf));
    const left = (kept?.answers || []).filter(each => !away.has(keyOf(each)) || each.answer.mine === true), count = (kept?.answers || []).length - left.length;
    if (!count) return 0;
    const {same} = pairing(kept.answers);
    questions.drop(session, saidOf(session, kept.jobUrl).filter(one => gone.some(each => same(one, each))));   // every record of the question: an older load's would give the old answer back
    write(session, {...kept, answers: left, dropped: droppedWith(kept, gone)});
    return count;
  }
  /** The boxes the person ticked or cleared on this very job's newest form (lib/kept-boxes.js). */
  const boxesFor = jobUrl => byJob(addressKey(jobUrl))?.boxes || [];
  /** What a fill of this very job must put back before anything else it knows (extension/page/fill-theirs.js): {session, values}, or null. */
  function theirsFor(jobUrl) {
    const kept = reread(byJob(addressKey(jobUrl))), values = theirsOf(kept);
    for (const field of markedKept(kept)) { reliability.mark(kept.session, 'held'); appLog('apply', 'kept answer held back: it holds our own mark', {session: kept.session, field}); }   // A229: the field, never the value
    return values.length ? {session: kept.session, values} : null;
  }
  /** Why a form is not sent by itself: the person's own answers could not be read ('lost'), or not each of them is proven to be in the page ('unproven', kept-theirs.js); '' when all are. */
  const notTheirs = session => { const kept = load(session); return unread(session) || kept?.lost ? 'lost' : allProven(kept) && boxesProven(kept) ? '' : 'unproven'; };
  const unproven = session => unprovenFields(load(session));
  /** The form opens again, or its page cannot be read: nothing of theirs is known to be in it. */
  const unprove = session => { const kept = load(session); if (kept?.version === 1 && kept.proven?.length) write(session, {...kept, proven: []}); };
  return {handAll, formOf, saidOf, dropAnswers, saveServed, drafts, afterCheck, files, boxesFor, theirsFor, unread, notTheirs, unproven, unprove, save, read, savedAt, saveEdit, forget, sweep, answersFor, offeredAgain, noteAsked, noteOpen, markDoubted, markChecked, answerMine, keptAnswers};
}

const instances = new WeakMap();
// Who takes the person's own answers of a form (lib/own-answers.js), set by the app (lib/learn-later.js): imported here it would bring the AI's code into app-core's tests, which load this file without it.
let handsTo = null;
/** Sets who takes them: take(storage, answers [{label, value}], {url}), which throws when they cannot be written, and the form then stays. Without it nothing is handed over. */
export const setHandOver = take => { handsTo = take; };
/** This app profile's kept forms (its folder `kept-forms`); an inert one for a storage with no folder (tests that pass `{}`). */
export function keptFormsFor(storage) {
  if (typeof storage?.path !== 'function') return createKeptForms('');
  if (!instances.has(storage)) instances.set(storage, createKeptForms(storage.path('kept-forms'), {seal: storage.seal, unseal: storage.unseal, permit: label => isPermit(storage, label), handOver: (answers, from) => handsTo?.(storage, answers, from)}));
  return instances.get(storage);
}
