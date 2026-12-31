// Which page the extension is on: the open session of a job, the confirmation-page check that marks an application Applied, and the AI's
// "what kind of page is this". Re-exported by server.js. Guarded by desktop/test/unit/main/confirmation.test.js, page-kind.test.js and targets.test.js.
import {judged, noteCodeAsked} from './code-step.js';   // a code sent from the drawer: did the site take it
import {sameJobId} from '../shared/app-core/job-id.js';
import {startAttempt} from './flow-health.js';
import {engineOf} from './ai/names.js';
import {notePausedSafely, pausedNow} from './ai-paused.js';
import * as terminals from './terminals.js';
import {backgroundApplyFor} from './background-apply-controller.js';
import * as contactDetails from './contact.js';
import * as notionGate from './notion-gate.js';
import {log as appLog} from './log.js';
import {aiClient, judgePage, reportedConfirmations} from './confirmation.js';
import {judgeAccount} from './account-judge.js';
import {judgeFill} from './ladder/fill-verify.js';
import {askRepair} from './ladder/fill-repair.js';
import {keptFor, noteRepair, repairStore} from './ladder/repair-kept.js';
import {judgeForm} from './form-judge.js';
import {judgeFormat} from './format-judge.js';
import {escalate} from './ladder/rung4-picture.js';
import {captureCall, noteAsk} from './live-capture.js';
import {forgetPageKind, kindKey, pageKind, pageKindCache, sketchBody} from './page-kind.js';
import {confirm as ladderConfirm, hit as ladderHit, ladderStore, lookup as ladderLookup, miss as ladderMiss, record as ladderRecord} from './ladder/learning.js';
import {otherStore, record as otherRecord} from './ladder/other.js';
import {digestLine} from './ladder/rung3-digest.js';
import {ladderLine, signalOf} from '../shared/ladder-core.js';
import {isFormOf} from './apply.js';
import {jobPart, sameJob} from '../renderer/same-job.js';
import {forgetNightKind, nightKind} from './ready-handoff.js';
import {jobOfTab} from './session-job.js';
import {localEnv} from './server-env.js';
import {proposalReporter} from './server-hooks.js';

// The session of the job a fill is on: the newest open one on that address (its posting, or a form of it).
export function sessionOfJob(url, list = terminals.list()) {
  const open = list.filter(session => !session.outcome && session.kind !== 'read' && (sameJob(session.url, url) || isFormOf(url, session.url)));
  return open.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))[0]?.id || '';
}
export const pageKey = url => String(url || '').split('#')[0].replace(/\/$/, '');

// One line per confirmation-shaped address per run of the app. A tab report arrives every 30 s.
// The address is not a submission. Marking happens only after a submit press and an AI read of the new page.
const reportedPages = new Set();
export async function markReportedConfirmations(_storage, tabUrls, {
  sessions = () => terminals.list(), log = appLog,
} = {}) {
  const open = sessions();
  for (const page of reportedConfirmations(tabUrls, open)) {
    const key = `${page.host}/${page.id}/${page.path}`;
    if (reportedPages.has(key)) continue;
    reportedPages.add(key);
    log('extension', page.matched
      ? 'confirmation-shaped page reported for an open session: waiting for a submit press'
      : 'confirmation-shaped page reported, no open session: not marked',
      {host: page.host, id: page.id, path: page.path});
  }
}

// The job a confirmation is about: the tab's own job address, else the posting its session was opened for (a live form session only; never a guess).
// Why (10 Dec 2026, owner: "send the session id with every extension report (confirmation included) so a lost job URL never loses the job"; 20 Dec 2026: the extension's
// address has no "#" part, so a session whose job is told apart only there answers for itself).
function confirmedJob(body, sessions) {
  const job = String(body?.job || ''), found = body?.session ? sessions.get(String(body.session)) : null;
  const own = found && found.kind === 'form' && !found.outcome ? String(found.url || '') : '';
  return /^https?:\/\//.test(job) && !jobPart(own) ? job : own || job;
}
// The job a live form session was opened for, or null.
const jobOf = (id, sessions) => { const found = id ? sessions.get(String(id)) : null; return found?.kind === 'form' && !found.outcome && /^https?:\/\//.test(found.url || '') ? {url: found.url, title: found.title || '', company: found.company || ''} : null; };
// The extension saw a submit press and then the page changed (a redirect, or new content where the form was).
// Read that page; mark Applied only when the read says it is the site's confirmation. `judge` is injectable
// so a test never calls a model.
/** Asks the AI whether the page after the person's Submit is the site's confirmation (body: the extension's report {job, session, page, title, headings, text, inputs, background}).
 * A yes marks the job Applied (the tab's job, else its live session's posting) and answers {ok, confirmation: true}; a no, a bot check or a missing job marks nothing and says why. */
export async function judgeConfirmation(storage, body, {judge = judgePage, client, mark, background, sessions = terminals} = {}) {
  const job = confirmedJob(body, sessions);
  if (!/^https?:\/\//.test(job)) return {ok: false, confirmation: false, error: 'job url is required'};
  // Why (23 Dec 2026, owner live): a confirmed Send is recorded on the job of the session that sent it. Read before the save below, which may end that session.
  const sender = jobOf(body?.background?.session, sessions), opened = jobOf(body?.session, sessions);
  const verdict = await judge(client === undefined ? aiClient(storage, {lane: 'page'}) : client, {url: body?.page || '', title: body?.title, headings: body?.headings, text: body?.text, inputs: body?.inputs});
  judged(body?.background?.session || body?.session, verdict, body?.background?.humanAt);
  appLog('extension', verdict.confirmation ? 'page after submit read as a confirmation' : `page after submit is not a confirmation${verdict.error ? `: ${verdict.error}` : ''}`,
    {host: verdict.host, path: verdict.path, inputs: verdict.inputs, ...(verdict.after ? {after: verdict.after} : {}), ...(verdict.usd != null ? {usd: verdict.usd} : {})});
  if (body?.background && verdict.botCheck) {
    await noteCodeAsked(body.background.session, verdict);   // before the hand-over: its row and its notice say what the page asks
    await (background || backgroundApplyFor(storage)).handle({...body.background, action: 'manual', reason: 'captcha_runtime'});   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
    return {ok: true, confirmation: false, manual: true, reason: 'captcha_runtime'};   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
  }
  if (!verdict.confirmation) return {ok: true, confirmation: false, error: verdict.error || '', after: verdict.after || '', ...(verdict.missing ? {missing: verdict.missing} : {})};   // missing: page text for this computer's screens, never logged (A169); after: what the page is (form, moved or unknown ''), kept with the hand-over (A63/A65)
  if (body?.background && !(await (background || backgroundApplyFor(storage)).outcome(body.background, true)).ok) return {ok: false, confirmation: false, error: 'No matching submission attempt.'};
  const marker = mark || ((...given) => localEnv(storage).markApplied(...given));
  const why = `submit, then a page change read as a confirmation (${verdict.host}${verdict.path})`;
  let result;
  try { result = await marker(sender?.url || job, why, sender ? {job: sender} : opened && sameJobId(opened.url, job) ? {orElse: opened} : {}); }
  finally { tellReceiptSaveFailed(sessions, body?.background?.session, result); }
  return {ok: !!result?.ok, confirmation: true, error: result?.ok ? '' : (result?.error || 'not marked'), message: result?.message || ''};
}

function tellReceiptSaveFailed(sessions, id, result) {
  if (result?.ok || !id) return;
  const record = sessions.record?.(id);
  if (record?.background?.state !== 'receipt_confirmed') return;
  record.background = {...record.background, receiptWriteFailed: true};
  try { const attempt = startAttempt('background', record.background.mode === 'auto' ? 'auto' : 'fill'); attempt.step('send'); attempt.end('failed', 'not-saved'); } catch { /* reporting never breaks applying */ }   // the site said yes and our list may not: we hear it before the person does
  sessions.report(id, {event: 'note', message: 'Employer receipt confirmed; the Applied record could not be saved.'});
}

// What kind of page is this (lib/page-kind.js): the AI decides once per site and page shape, the answer is kept on this Mac. The extension
// asks before it acts on a page of an application's journey, and goes by its structure rule when this has no kind. `decide` is injectable.
let kindCache = null;
// A remembered answer (no AI call) is said once per page shape every 10 minutes: a page that waits for the person is asked every ~20 s, and the same line
// filled the log (twin, 9 Oct 2026: 50 lines in 20 min). An AI answer, an error or a different kind is always said.
export const KIND_SAID_MS = 10 * 60 * 1000;
const kindSaid = new Map();   // shape -> {kind, at}
export function kindWorthSaying(answer, said = kindSaid, now = Date.now()) {
  if (!['remembered', 'learned'].includes(answer?.by) || !answer.shape) return true;
  const last = said.get(answer.shape);
  if (last && last.kind === answer.kind && now - last.at < KIND_SAID_MS) return false;
  said.set(answer.shape, {kind: answer.kind, at: now});
  return true;
}
let others = null;   // the shapes the ladder could not read (lib/ladder/other.js)
const othersOf = storage => { const file = storage.path('ladder-other.json'); if (others?.file !== file) others = {file, store: otherStore(file)}; return others.store; };
let ladder = null;   // the ladder's learned answers (lib/ladder/learning.js), one store per file
let repairs = null;   // the fill ladder's kept repairs per control fingerprint (lib/ladder/repair-kept.js), one file per data folder
const repairsOf = storage => { if (typeof storage?.path !== 'function') return {data: {kept: {}, tally: {}}, save() {}}; const file = storage.path('fill-repairs.json'); if (repairs?.file !== file) repairs = {file, store: repairStore(file)}; return repairs.store; };
const ladderOf = storage => { const file = storage.path('ladder-learning.json'); if (ladder?.file !== file) ladder = {file, store: ladderStore(file)}; return ladder.store; };
/** The fill's AI cannot answer at all: kept as the app's "AI paused" for the engine in use, the line Jobs and Focus draw (a later good answer clears it). -> the answer's field, or {}. */
function aiStoppedOf(storage, {aiStopped, held}) {
  if (!aiStopped) return {};
  if (!held) notePausedSafely(storage, {engine: engineOf(storage), answered: 0, stopped: aiStopped}, appLog);   // a held stop is not stamped again: Fill never extends its hour
  return {aiStopped: {reason: aiStopped}};
}
// The AI in use is known paused (lib/ai-paused.js pausedNow): the fill stops before any AI call, with the words of a fresh stop (owner's bug, 17 Dec 2026, via coordinator 27).
// Why (17 Dec 2026, owner: "Add Try again"): a fill on a tab whose AI stopped (extension/ai-stopped.js) is the person's Try again: it asks the AI once.
async function askUnlessPaused(storage, retry, ask) {
  const held = !retry && pausedNow(storage.settings?.(), engineOf(storage));   // a stand-in store with no settings holds nothing
  if (!held) return ask();
  appLog('extension', 'page kind: not asked, the AI in use is paused', {reason: held.reason});
  return {error: 'the AI in use is paused', aiStopped: held.reason, held: true};
}
export async function decidePageKind(storage, body, {decide = pageKind, client} = {}) {
  kindCache ||= pageKindCache(storage.path('page-kinds.json'));
  const learnt = ladderOf(storage), shapeOf = kindKey({url: body?.url, controls: body?.controls});
  if (body?.forget || body?.signal === 'contradicted') {   // the page contradicted its kept kind: dropped, asked again next visit (a learned answer is dropped with it: one miss)
    forgetNightKind(body?.url, jobOfTab(body?.url));   // the page contradicted the night too: asked as any page from now on
    const dropped = forgetPageKind(kindCache, {url: body?.url, controls: body?.controls});
    if (shapeOf && ladderMiss(learnt, shapeOf)) appLog('extension', 'ladder: learned answer dropped (one miss)', {shape: shapeOf});
    appLog('extension', `page kind forgotten: ${String(body.reason || 'contradicted by the page').slice(0, 80)}`, {shape: dropped || '(nothing kept)', was: String(body.kind || '').slice(0, 20)});
    appLog('extension', ladderLine({rung: 1, signal: 'contradicted'}), {shape: dropped || '(nothing kept)'});   // the kept answer (rung 1) the page contradicted: the line /admin/form-filling/lab reads
    return {ok: true, forgotten: !!dropped};
  }
  if (body?.why === 'other') {   // the ladder ended with no usable answer: the shape is counted and logged, never its text (lib/ladder/other.js)
    const reported = otherRecord(othersOf(storage), shapeOf);
    if (reported) appLog('extension', `ladder: other shape=${shapeOf}`);
    return {ok: true, reported};
  }
  if (body?.verified !== undefined && Number(body?.rung) < 3) {   // the page confirmed a decision of the fast tier (0 structure, 1 kept, 2 sketch): counted, never kept (lib/ladder/learning.js confirm)
    const confirmed = ladderConfirm(learnt, shapeOf, {rung: body.rung, outcome: body.outcome, kind: body.kind, verified: body.verified});
    if (confirmed) appLog('extension', `ladder: confirmed by rung ${body.rung}`, {shape: shapeOf, kind: body.kind, outcome: body.outcome});   // fixed values: the CI pool and the replays read it (e2e/lib/ladder-moves.mjs)
    return {ok: true, confirmed};
  }
  if (body?.verified !== undefined) {   // the extension saw the page move on after a rung 3 or 4 answer (or the person did not override it): kept for the shape, fixed values only
    const kept = ladderRecord(learnt, shapeOf, {rung: body.rung, outcome: body.outcome, kind: body.kind, signal: body.signal, verified: body.verified});
    if (kept) appLog('extension', `ladder: learned by rung ${body.rung}`, {shape: shapeOf, kind: body.kind, outcome: body.outcome});
    return {ok: true, learned: kept};
  }
  if (body?.confirmed === true) {   // the page confirmed the learned answer
    const hit = !!(shapeOf && ladderHit(learnt, shapeOf));
    if (hit) appLog('extension', 'ladder: learned answer confirmed', {shape: shapeOf});
    return {ok: true, hit};
  }
  if (nightKind(body?.url, jobOfTab(body?.url)) === 'form' && body?.fresh !== true && body?.digest !== true) {   // Ready to send's Open in Chrome: the night filled this very page as a form; its kind is not asked again (lib/ready-handoff.js)
    appLog('extension', 'page kind: form, from last night\'s fill', {shape: shapeOf || ''});
    return {kind: 'form', role: 'form', confidence: 1, by: 'night', rung: 1, signal: 'confident', shape: shapeOf, applyButton: '', accountStep: ''};
  }
  if (!body?.forget) noteAsk(body?.url);   // the moment of the ask, for the e2e capture only (lib/live-capture.js)
  const answer = await askUnlessPaused(storage, body?.retry === true, () => decide(client === undefined ? aiClient(storage, {lane: 'page'}) : client, sketchBody(body), kindCache, {fresh: body?.fresh === true, digest: body?.digest === true, learned: shape => ladderLookup(learnt, shape)}));   // frames: the hosts of visible frames (a bot check), lib/page-kind.js
  if (kindWorthSaying(answer)) appLog('extension', answer.kind && !answer.error ? `page kind: ${answer.kind}` : `page kind: none (${answer.error || 'no answer'}), the structure rule decides`,
    {shape: answer.shape || '', by: answer.by || '', rung: answer.rung ?? null, confidence: answer.confidence ?? null, ...(answer.usd != null ? {usd: answer.usd} : {}), ...(answer.botCheck ? {botCheck: true} : {}), ...(answer.retried ? {retried: true} : {}), ...(answer.applyBy ? {applyBy: answer.applyBy} : {}), frames: Array.isArray(body?.frameCandidates) ? body.frameCandidates.length : 0, ...(Number.isInteger(answer.formFrame) && answer.formFrame >= 0 ? {formFrame: answer.formFrame} : {}), ...(body?.digest === true ? {digest: true} : {}), ...(answer.dropped ? {dropped: answer.dropped} : {})});   // applyBy 'other' and a dropped address are listed with the shape, never silent
  if (answer.digestSaid) appLog('extension', digestLine(answer.digestSaid), {shape: answer.shape || ''});   // the digest's validated answer: ids and fixed words only
  captureCall({route: '/extension/page-kind', request: {...sketchBody(body), digest: body?.digest === true, fresh: body?.fresh === true}, answer});   // written only under the e2e harness (lib/live-capture.js)
  const climb = ladderLine({rung: answer.rung, signal: answer.signal});   // `ladder: rung N signal S`: the line the admin page reads; nothing for a confident rung
  if (climb) appLog('extension', climb, {shape: answer.shape || '', ...(answer.dropped ? {dropped: answer.dropped} : {})});
  // An Apply button the AI named for the first time goes to the shared label meanings (the button's wording only; 2-3 installs start a canary).
  if (answer.by === 'ai' && answer.applyButton && !answer.applyRoute) proposalReporter([{key: 'apply_button', phrase: answer.applyButton}]);
  const ladder = {...(answer.rung != null ? {rung: answer.rung} : {}), ...(answer.signal ? {signal: answer.signal} : {})};   // which rung answered and with what signal: the extension climbs on it (extension/ladder/core.js)
  return answer.error ? {ok: true, kind: '', error: answer.error, ...ladder, ...aiStoppedOf(storage, answer)}   // an AI that cannot answer: the fill stops (extension/ai-stopped.js)
    : {ok: true, kind: answer.kind, role: answer.role, by: answer.by, confidence: answer.confidence, applyButton: answer.applyButton || '', applyRoute: answer.applyRoute || '', applyBy: answer.applyBy || '', applyEmail: answer.applyEmail || '',
      accountStep: answer.accountStep || '', registerControl: answer.registerControl || '', signinControl: answer.signinControl || '', accountButton: answer.accountButton || '',
      ...ladder, ...(answer.digest ? {digest: answer.digest} : {}), form_frame: answer.formFrame ?? -1,
      ...(answer.stillDrawing ? {stillDrawing: true} : {}), ...(answer.botCheck ? {botCheck: true} : {})};   // stillDrawing: the extension reads again (ladder/still-drawing.js); a check in front of the page: the extension hands it to the person (fill-flow.js)
}

/** Which sort of pick it was, for the log, never its text (A243): '' for none. */
const pickKind = found => { if (!found.choice) return ''; if (found.catchAll) return 'catch-all'; return found.how === 'same' ? 'exact' : 'meaning'; };

// Which of a page's own buttons means what the extension needs (a cookie banner's "reject non-essential", the extension/visit.js fallback
// when its words know none of them), in any language: lib/option-pick.js, kept per meaning and set of buttons. Labels only, never a value.
export async function pickChoice(storage, body, {client} = {}) {
  if (body?.consent === true && storage.settings().acceptConsents === false) return {ok: true, choice: ''};
  // Up to 300 choices, as many as the page sends: no country list is longer (31 Dec 2026: cut at 60, a country past the letter D was never among them).
  const options = (Array.isArray(body?.options) ? body.options : []).map(text => String(text).replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean).slice(0, 300);
  const value = String(body?.value || '').slice(0, 80), label = String(body?.label || '').slice(0, 80);
  const searchable = body?.searchable === true, tried = (Array.isArray(body?.tried) ? body.tried : []).map(text => String(text).slice(0, 80)).slice(0, 3);   // a search box, and what was typed in it (lib/option-pick.js)
  if ((!options.length && !searchable) || !value) return {ok: true, choice: ''};
  const {pickOption, forgetOption, unanswered} = await import('./option-pick.js');
  if (body?.forget) {   // the button was pressed and the banner is still there: the kept answer was wrong (lib/kept-decisions.js)
    const dropped = forgetOption(storage, {label, value, options});
    appLog('extension', `button by meaning: kept answer ${dropped ? 'forgotten' : 'not kept'}: the page still shows it`, {meaning: value.slice(0, 40), buttons: options.length});
    return {ok: true, forgotten: dropped};
  }
  const found = await pickOption(storage, {label, value, options, searchable, tried, consent: body?.consent === true}, {client: client === undefined ? aiClient(storage, {lane: 'page'}) : client, log: appLog});
  const kind = pickKind(found);
  appLog('extension', `button by meaning: ${found.choice ? 'picked' : found.searches?.length ? 'search' : 'none'}`, {meaning: value.slice(0, 40), how: found.how, ...(kind ? {kind} : {}), buttons: options.length, ...(searchable ? {searches: found.searches?.length || 0, tried: tried.length} : {})});
  return {ok: true, choice: options.includes(found.choice) ? found.choice : '', ...(found.catchAll ? {catchAll: true} : {}), ...unanswered(found), ...(searchable ? {searches: found.searches || []} : {})};
}

// Which button of a popup in the way closes it without agreeing to anything (lib/popup-pick.js): the popup's text and its own buttons in, one of them or none out.
export async function pickPopup(storage, body, {client} = {}) {
  const {pickDismiss, forgetDismiss} = await import('./popup-pick.js');
  if (body?.forget) {   // its button was pressed and the popup is still there: the kept answer was wrong (lib/kept-decisions.js)
    const dropped = forgetDismiss(storage, {text: String(body?.text || '').slice(0, 600), buttons: Array.isArray(body?.buttons) ? body.buttons.slice(0, 20) : []});
    appLog('extension', `popup: kept button ${dropped ? 'forgotten' : 'not kept'}: the popup is still there`, {buttons: Array.isArray(body?.buttons) ? body.buttons.length : 0});
    return {ok: true, forgotten: dropped};
  }
  const found = await pickDismiss(storage, {text: String(body?.text || '').slice(0, 600), buttons: Array.isArray(body?.buttons) ? body.buttons.slice(0, 20) : []}, {client: client === undefined ? aiClient(storage, {lane: 'page'}) : client, log: appLog});
  appLog('extension', `popup: ${found.button ? 'closed by its button' : 'left alone'}`, {how: found.how});
  return {ok: true, button: found.button};
}

// What each button of a cookie banner does (lib/popup-pick.js): the banner's own labels in, one fixed effect each out; `unanswered` when the AI did not judge them all.
export async function pickCookieButtons(storage, body, {client} = {}) {
  const {cookieButtonsAnswer} = await import('./popup-pick.js');
  return cookieButtonsAnswer(storage, body, {client: client === undefined ? aiClient(storage, {lane: 'page'}) : client, log: appLog});
}

// Which upload slot of a form takes the CV as a document, not an "import my details from my CV" feature (lib/upload-pick.js): the slots' titles in, one of them or none out.
export async function pickUploadSlot(storage, body, {client} = {}) {
  const {pickUpload} = await import('./upload-pick.js');
  const found = await pickUpload(storage, {titles: Array.isArray(body?.titles) ? body.titles.slice(0, 12) : []}, {client: client === undefined ? aiClient(storage, {lane: 'page'}) : client, log: appLog});
  appLog('extension', `upload: ${found.title ? 'the CV slot is named' : 'no CV slot named'}`, {how: found.how});
  return {ok: true, title: found.title};
}

/** A judgment's log fields: fixed words, the page's own label, and what the page did with the file (lib/form-judge.js file_state). */
const judgmentLog = answer => ({botCheck: !!answer.botCheck, ...(answer.check ? {check: answer.check} : {}), ...(answer.needs ? {needs: answer.needs.slice(0, 60)} : {}), ...(answer.needsKind ? {needsKind: answer.needsKind} : {}), ...(answer.fileState ? {file: answer.fileState} : {}), ...(answer.unlisted ? {unlisted: answer.unlisted} : {}), ...(answer.namedNotChosen ? {namedNotChosen: true} : {}), ...(Number.isInteger(answer.open) ? {open: answer.open} : {}), ...(answer.reasked ? {reasked: true} : {}), ...(answer.unnamed ? {unnamed: true} : {})});
// The form judge's login-wall and account-to-create flags, only when it gave them (the apply triage read, PR C2a); an absent flag stays absent, never false.
const pageFlags = answer => ({...(typeof answer.loginWall === 'boolean' ? {loginWall: answer.loginWall} : {}), ...(typeof answer.accountCreation === 'boolean' ? {accountCreation: answer.accountCreation} : {})});   // words-ok: the judge's own flag names, not a page word list
// What only a form judgment carries to the extension (extension/next-step.js, ladder/silence.js).
const formFields = (phase, answer) => phase === 'form' && !answer.error ? {step: answer.step || 'unsure', nextControl: answer.nextControl || '', submitControl: answer.submitControl || '', confidence: answer.confidence || 0, ...(answer.check ? {check: answer.check} : {}), blockedKind: answer.blockedKind || '', fileState: answer.fileState, ...(answer.unnamed ? {unnamed: true} : {})} : {};
// The AI's judgment on a sign-up page, before the account button ('ready') or after it ('result'): fixed answers, never a value the person typed (lib/account-judge.js).
export async function decideAccountJudge(storage, body, {judge = judgeAccount, client} = {}) {
  if (body?.phase === 'format') {   // another way to write a value the site refused (lib/format-judge.js): the site's error text in, one fixed writing out
    const found = await judgeFormat(client === undefined ? aiClient(storage, {lane: 'page'}) : client, body);
    appLog('extension', found.error ? `format judgment: none (${found.error})` : `format judgment: ${found.format}`);
    return found.error ? {ok: true, answer: '', error: found.error} : {ok: true, answer: found.format, format: found.format};
  }
  if (body?.phase === 'fill') {   // the fill ladder's fill_verify, SHADOW: the verdicts are logged, nothing acts on them (lib/ladder/fill-verify.js)
    const found = await judgeFill(client === undefined ? aiClient(storage, {lane: 'page'}) : client, body?.sketch || {});
    appLog('extension', found.error ? `fill verify (shadow): none (${found.error})` : 'fill verify (shadow)', found.error ? {} : {...found.counts, misses: found.verdicts.filter(row => row.verdict !== 'ok').map(row => `${row.n}:${row.verdict}${row.reason ? `/${row.reason}` : ''}`).slice(0, 12)});
    return found.error ? {ok: true, answer: '', error: found.error} : {ok: true, answer: 'shadow', verdicts: found.verdicts, counts: found.counts};
  }
  if (body?.phase === 'repair-result') {   // what each repair did (extension/ladder/fill-climb.js): a page-independent one that worked is kept for its control's fingerprint, a kept one that failed is dropped
    const noted = (Array.isArray(body?.results) ? body.results : []).slice(0, 3).map(row => noteRepair(repairsOf(storage), row)).filter(Boolean);
    appLog('extension', 'fill repair results', {kept: noted.filter(said => said === 'kept').length, dropped: noted.filter(said => said === 'dropped').length, rows: noted.length});
    return {ok: true, noted};
  }
  if (body?.phase === 'repair') {   // the fill ladder's fill_repair (lib/ladder/fill-repair.js): closed verbs on numbered controls; the extension acts on them only behind its pool switch (extension/ladder/fill-climb.js)
    const found = await askRepair(client === undefined ? aiClient(storage, {lane: 'page'}) : client, body?.sketch || {}, Array.isArray(body?.verdicts) ? body.verdicts : [], {keptFor: fp => keptFor(repairsOf(storage), fp)});
    appLog('extension', found.error ? `fill repair: none (${found.error})` : 'fill repair', found.error ? {} : {...found.counts, repairs: found.repairs.map(row => `${row.n}:${row.verb}${row.option ? `#${row.option}` : ''}${row.refused ? ' refused' : ''}`).join(' ')});   // numbers and verbs, never a label
    return found.error ? {ok: true, answer: '', error: found.error} : {ok: true, answer: 'repair', repairs: found.repairs, counts: found.counts};
  }
  const phase = body?.phase === 'result' ? 'result' : body?.phase === 'form' ? 'form' : 'ready';
  noteAsk(body?.sketch?.url, {route: '/extension/account-judge'});   // the page as this ask saw it, kept by the e2e capture (lib/live-capture.js)   // 'form': the application form's own readiness (lib/form-judge.js)
  const answer = phase === 'form' ? await judgeForm(client === undefined ? aiClient(storage, {lane: 'page'}) : client, body?.sketch || {}, {again: body?.again === 'check'}) : await judge(client === undefined ? aiClient(storage, {lane: 'page'}) : client, body?.sketch || {}, phase);
  captureCall({route: '/extension/account-judge', request: {phase, sketch: body?.sketch || {}}, answer: {answer: answer.answer || '', error: answer.error || '', needsKind: answer.needsKind || '', step: answer.step || '', blockedKind: answer.blockedKind || ''}});   // the live ask a replay's miss is compared with (e2e only, scrubbed: lib/live-capture.js)
  appLog('extension', answer.error ? `account judgment ${phase}: none (${answer.error})` : `account judgment ${phase}: ${answer.answer}`, judgmentLog(answer));   // the page's own labels (and a label the AI named that the page lacks), never a value
  const judged = {rung: 2, signal: signalOf(answer)}, climb = ladderLine(judged);   // the same fixed signals as page-kind
  if (climb) appLog('extension', climb, {phase});
  const next = formFields(phase, answer);
  const background = phase === 'form' && body?.background ? await backgroundApplyFor(storage).judgment(body, answer) : null;
  return answer.error ? {ok: true, answer: '', error: answer.error, ...judged} : {ok: true, ...judged, answer: answer.answer, needs: answer.needs, needsKind: answer.needsKind || '', consentRequired: !!answer.consentRequired, botCheck: answer.botCheck, ...pageFlags(answer), ...next, ...(background ? {background} : {})};
}

// The closer look (lib/ladder/rung4-picture.js): a picture with typed values hidden, one fixed action back; opt-in, capped, account pages only. A feedback body remembers what worked.
export async function decideEscalation(storage, body, {client, contact} = {}) {
  let answer = await escalate(storage, body, {client: client === undefined ? aiClient(storage, {lane: 'page'}) : client});
  if (answer.action === 'fill') {   // the value comes from the person's own contact details, here, and goes only to the extension: never to the model, never to the log
    const details = await Promise.resolve(contact ? contact() : notionGate.tracking(storage) ? contactDetails.read(storage) : {}).catch(() => ({})) || {};
    const value = String(details[answer.detail] || (answer.detail === 'full_name' ? [details.first_name, details.last_name].filter(Boolean).join(' ') : '') || '').trim();
    answer = value ? {...answer, value} : {ok: true, action: 'ask_person', why: 'that detail is not saved in Your details'};
  }
  if (!body?.feedback) appLog('extension', `closer look: ${answer.action}${answer.why ? ` (${answer.why})` : ''}`, {by: answer.by || '', ...(answer.control ? {control: answer.control.slice(0, 60)} : {}), ...(answer.detail ? {detail: answer.detail} : {}), ...(answer.option ? {option: answer.option.slice(0, 40)} : {})});   // which detail, never its value
  if (body?.feedback) return answer;
  const looked = {rung: 4, signal: signalOf(answer)}, climb = ladderLine(looked);   // the closer look is rung 4: the same fixed signals
  if (climb) appLog('extension', climb, {why: String(answer.why || '').slice(0, 60)});
  return {...answer, ...looked};
}
