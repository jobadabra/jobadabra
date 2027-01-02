// Completes one tab's fill passes, verifies the settled controls and records the original run report.
// Invariants: see extension/fill-flow.js.
import {keepRun, privateLabels} from './run-row.js';
import {chainOf, recorded, withQuote} from './answer-chain.js';
import {checkedDrafts, offeredKit} from './drafts-later.js';
import {answerFieldType, apiFor, answersOrDropped, clickCombos, debuggerTurn} from './flow.js';
import {MENU_REASONS, OLD_MENU_REASON, applyCombos} from './menu-reason.js';
import {HELD, layerOnTop} from './dialog-after-fill.js';
import {decide} from './log.js';
import {plainWhy,plainWhyDisplay} from './ai-reply.js';
import {verdictFields} from './eligibility-verdict.js';
import {typeNotTakenOnTab} from './fill-verify.js';
import {climbFill} from './ladder/fill-climb.js';
import {readBackCounts, settleTrace, withoutCvOnOtherPages} from './trace-settle.js';
import {controlDoor} from './ladder/control-door.js';
import {fillCard, markCardId} from './fill-card.js';
import {markCauses} from './ladder/control-marks.js';
import {addressNow, stillOnPage} from './one-fill.js';
import {armRecordUpdate, runUpdateBody} from './ladder/record-update.js';
import {mayAcceptConsents} from './fill-settings.js';

// Why a field was left that is the extension's fault, not missing data (desktop/lib/reports.js reports these).
const WRITTEN = 'written';   // page/fill.js's reason for an open question the AI read as the person's own words (category written)
const KIND_REASON = /^(legal|demographic|the AI gave no answer)/;   // words-ok: our own trace reasons (page/fill.js): a kind the AI returned with no value, kept from the later pass like written
const DECLINED = 'standard answer (demographics)';   // page/fill-plan.js armDemographics: a voluntary menu nothing saved answers, declined once the AI has had its say
const PROPOSED = 'proposed for you to confirm';   // page/fill.js's reason for a question the AI proposed an answer for (app-core/test/fill-trace-proposed.test.js keeps them equal)
const MECHANICAL = [...MENU_REASONS.map(item => item.text), OLD_MENU_REASON,
  'answer given, but the field did not take it', 'question text not found on the page',
  'question on the page not read'];

// Records the first pass and returns the reason updater used by both menu passes.
export function noteFirstFill({summary, pendingAI, later, me, step}) {
  step('filled the page');
  if (pendingAI) decide('fill', 'first fields filled', {fields: summary?.filled || 0, waiting: later.length}).catch(() => {});   // before Claude's answers
  // Your details couldn't be read (Notion failed and there was no earlier copy): say so on the fields it left,
  // not "no answer", and in the panel, so Fill again is the obvious next step.
  if (me?.contactError && !Object.keys(me.contact || {}).length && summary) {
    const why = `your details couldn't be read (${me.contactError}): Fill again in a minute`;
    for (const row of summary.trace || []) if (row.reason === 'no answer in the kit, Profile or your details' && /name|e-?mail|phone|country|city|location/i.test(row.label)) row.reason = why;
    summary.todo = [`Your name and email weren't filled: ${why}`, ...(summary.todo || [])];
  }
  // An armed menu no trusted click reached keeps its page reason until here: say so, with why (menu-reason.js "dropdown not clicked").
  const notClicked = why => { for (const row of summary.trace || []) if (row.reason === OLD_MENU_REASON) row.reason = `dropdown not clicked: ${why}`; };
  return notClicked;
}

// Chooses the first pass's armed menus, preserving the page's reasons when no click reaches them.
export async function chooseFillMenus({tab, config, summary, debug, onStep, step, inPage, notClicked}) {
  const armedLeft = () => inPage(tab.id, () => window.__jobadabraArmedCount?.() || 0);
  const clickDropdowns = config.clickDropdowns !== false;  // on unless turned off in Settings
  if (!clickDropdowns) notClicked('"Fill drop-down menus too" is off');
  if (!clickDropdowns && await armedLeft()) {
    // Say why they're left, and how to have them chosen automatically.
    summary.todo = [...(summary.todo || []), 'Tip: turn on "Fill drop-down menus too" in the extension Settings to have these chosen for you'];
  }
  if (clickDropdowns) {
    onStep('Choosing the drop-down answers…');
    try {
      const combos = await clickCombos(tab.id);
      debug.dropdowns = combos;
      step('clicked dropdowns');
      const picked = combos.filter(c => c.picked).length;
      applyCombos(summary.trace, combos);   // what the pick observed (menu-reason.js)
      notClicked('the pick never reached it');
      if (picked) {
        summary.filled = (summary.filled || 0) + picked;
        summary.todo = (summary.todo || []).filter(item => !/highlighted dropdown/.test(item));
        const left = await inPage(tab.id, () => window.__jobadabraArmedCount());
        if (left) summary.todo.unshift(`Click the ${left} highlighted dropdown(s); each picks its answer when opened`);
      }
    } catch (error) {
      debug.errors.push(`dropdowns: ${error.message}`);
      notClicked('the click failed');
      summary.todo = [`Drop-downs not chosen automatically (${plainWhy(error)}): click each highlighted one`, ...(summary.todo || [])];
    }
  }
}

// The meter names the open questions separately from eligibility or other form checks.
function questionStep(fields, {withKit, known}) {
  const required = fields.filter(field => field.required).length, optional = fields.length - required;
  const counts = [required && `${required} required`, optional && `${optional} optional`].filter(Boolean).join(' and ');
  if (!known) return 'AI is checking the form…';
  if (!counts) return withKit ? 'AI is checking the remaining fields…' : "AI is checking you're eligible…";
  const questions = fields.length === 1 ? 'question' : 'questions';
  return `AI is answering ${counts} ${questions}${withKit ? '…' : " and checking you're eligible…"}`;
}

// Pair the earlier ask with the current form. A regenerated id needs one matching question on each read.
function pendingQuestions(before, form) {
  const current = new Map(form.map(field => [field.field, field]));
  return new Map(before.flatMap(field => {
    const read = current.get(field.field);
    if (read) return [[field.field, read]];
    const sameQuestion = row => row.label === field.label && answerFieldType(row) === field.type;
    if (!field.label || before.filter(sameQuestion).length !== 1) return [];
    const matches = form.filter(sameQuestion);
    return matches.length === 1 && !before.some(row => row.field === matches[0].field) ? [[field.field, matches[0]]] : [];
  }));
}

// Send contact corrections to the page planner, which owns the check for user edits.
function applicableAnswers({answers, kept_fields: earlier = []}, questions, contactFields) {
  return answers.flatMap(answer => {
    const field = questions.get(answer.field);
    if (!field || (field.filled && !contactFields?.has(answer.field))) return [];
    return [{...withQuote(answer, earlier), field: field.field, question: answer.question || field.label}];   // `earlier` holds the ids the app was asked with
  });
}

// Store answers only after a readable form confirms where they belong, and keep the first fill on an eligibility stop.
async function finishEligibility({tab, config, cacheKey, summary, force, later}, ai, form) {
  if (form) await chrome.storage.session.set({[cacheKey(tab)]: {url: tab.url.split('#')[0], ai, test: !!config.testMode, asked: later.map(field => field.field)}});
  // Settings → "Check eligibility before filling" off (for testing): fill regardless. Not eligible: what is filled stays (owner, 11 Oct 2026), the rest waits;
  // the first pass's rows go with the stop, so its fields are logged as on every other end (the smoke counted them as none, 11 Oct 2026).
  if (!ai.eligible && !force && config.checkEligibility !== false) return {...summary, ineligible: true, partly: true, note: ai.eligibility_note || '', usd: ai.usd, ...verdictFields({ai})};
}

// The AI could not judge what an older kit holds for the open fields: those answers are offered on the page, never typed.
// Why (A277, 24 Dec 2026): after a failed ask a voluntary menu is not declined either, with offers or kept answers or without. The person may have saved an answer to it and only the AI could have said so; a decline clicked now
// would stand in its way on the next fill too. It stays empty, as any question of an ask that failed.
// The reply of a failed ask still carries the answers kept from before (`kept`, app-core/src/answer-route.js): those are filled first, and no kit offer stands in for one.
async function fillWithoutAI(run, asked, kept, questions) {
  const extra = kept?.answers ? run.useRemembered(applicableAnswers(kept, questions, run.contactFields)) : [];
  const done = new Set((kept?.answers || []).map(answer => answer.field));
  const open = asked.filter(field => !done.has(field.field));
  const offers = [...(run.offers || []).filter(offer => open.some(field => field.field === offer.field)), ...offeredKit(run.kitDrafts).filter(offer => !done.has(offer.field))];
  if (extra.length || offers.length) await fillExtraAnswers(run, null, [...extra, ...offers], open).catch(() => {});
}

// The questions a pick of this fill opened (a menu's "Other" and the box under it): on the form now, not when it was first read, and never asked. A control the page re-created under a new id is no new question.
const openedSince = (first, asked, form) => {
  const now = new Set(form.map(row => row.field)), known = new Set([...first, ...asked].map(row => row.field));
  const redrawn = new Set(first.filter(row => !now.has(row.field)).map(row => row.label));
  return row => !known.has(row.field) && !redrawn.has(row.label);
};

// Asks the AI once about what the picks opened, and fills it. Why (A277, 23 Dec 2026): "Other" was picked and its "please specify" box stayed empty, asked of nobody. A box that one opens is the person's.
async function answerOpened(run, first, asked) {
  const {tab, config, debug, readForm, openQuestions, askAnswers, useRemembered, kitAnswers, me, step} = run;
  const form = await readForm(tab).catch(() => null);
  if (!form) return;
  const {open: opened} = await openQuestions(tab, form, kitAnswers, me, config, openedSince(debug.form || [], asked, form));
  if (!opened.length) return;
  decide('fill', 'a pick opened more questions: asking once', {fields: opened.length}).catch(() => {});
  debug.sentToClaude = [...(debug.sentToClaude || []), ...opened.map(field => field.field)];
  const ai = await askAnswers(tab, config, opened).then(answersOrDropped).catch(error => { debug.errors.push(`Claude (what a pick opened): ${error.message}`); return null; });   // the rest of the fill stands
  if (!ai) return;
  step('AI answered what a pick opened');
  const extra = useRemembered(applicableAnswers(ai, new Map(opened.map(field => [field.field, form.find(row => row.field === field.field)])), run.contactFields));
  const held = (extra.length ? await fillExtraAnswers(run, ai, extra) : null) || await fillDrafts({...run, kitDrafts: []}, ai);
  if (first && ai.usd) first.usd = (first.usd || 0) + ai.usd;
  return held;
}

// The drafted answers, once they were checked (drafts-later.js): filled last, into the fields as they are now, and kept with the answers a second fill of this page takes again.
async function fillDrafts(run, ai) {
  const {tab, readForm, useRemembered, cacheKey} = run, ofKit = new Map((run.kitDrafts || []).map(draft => [draft.field, draft.value]));
  const drafts = await checkedDrafts(run, ai);
  if (!drafts.length) return;
  const kept = (await chrome.storage.session.get(cacheKey(tab)))[cacheKey(tab)];
  if (kept?.ai?.drafts_later) await chrome.storage.session.set({[cacheKey(tab)]: {...kept, ai}});
  const form = await readForm(tab).catch(() => null);
  const extra = form ? useRemembered(applicableAnswers({answers: drafts}, new Map(form.map(row => [row.field, row])), run.contactFields)).map(answer => (ofKit.get(answer.field) === answer.value ? {...answer, source: 'kit'} : answer)) : [];
  if (extra.length) return await fillExtraAnswers(run, ai, extra);
}

// A kit that covers the whole form leaves nothing to ask, but its own texts are still checked before they are typed.
async function fillKitOnly(run) {
  const {tab, config, useAI, askAnswers, kitDrafts} = run;
  if (!useAI || !kitDrafts?.length || run.ai) return;
  run.ai = await askAnswers(tab, config, [], true, kitDrafts).then(answersOrDropped).catch(() => ({answers: [], usd: 0, drafts_later: {offers: offeredKit(kitDrafts)}}));
  return await fillDrafts(run, run.ai);
}

// Awaits the later answer and applies it; errors leave the first pass in place.
export async function fillLaterAnswers(run) {
  const {tab, config, useAI, withKit, pendingAI, onStep, step, debug, askAnswers, useRemembered,
    readForm, openQuestions, kitAnswers, me} = run;
  let {ai, aiError} = run;
  const before = run.later;
  if (!(before.length && useAI)) return await fillKitOnly(run) || await fillDrafts(run, ai);   // answers kept from this page's last fill may still wait for their drafts (Fill anyway)
  let questions = new Map();
  try {
    const form = await readForm(tab).catch(error => {
      if (error.dropped) throw error;
      return null;
    });
    if (!form) {
      aiError = 'the form could not be read after the first fill';
      debug.errors.push(aiError);
      // Kit requests start from a fresh form; only the no-kit path has an early request to await.
      if (withKit || !pendingAI) return;
    }
    const byField = new Map((form || []).map(field => [field.field, field]));
    // The kit has had its go. An in-flight ask uses the current fields to count and apply its answers.
    const later = withKit ? (await openQuestions(tab, form, kitAnswers, me, config)).open : [];
    if (withKit && !later.length) { const held = await fillKitOnly(run); ({ai} = run); return held; }
    if (withKit) debug.sentToClaude = later.map(field => field.field);
    questions = withKit ? new Map(later.map(field => [field.field, byField.get(field.field)])) : pendingQuestions(before, form || []);
    const counted = [...questions.values()].filter(field => field && !field.filled && !field.legal);
    onStep(questionStep(counted, {withKit, known: !!form}));
    ai = answersOrDropped(pendingAI ? await pendingAI : await askAnswers(tab, config, later, true, run.kitDrafts));
    step('AI answered (after the fill)');
    const stopped = withKit ? null : await finishEligibility(run, ai, form);
    if (stopped) return stopped;
    const extra = useRemembered(applicableAnswers(ai, questions, run.contactFields));
    if (!extra.length && !run.summary?.declinesWait) return await fillDrafts(run, ai);   // a voluntary menu nothing answered still takes its decline choice, in the pass below
    return await fillExtraAnswers(run, ai, extra) || await answerOpened(run, ai, later) || await fillDrafts(run, ai);
  } catch (error) {
    if (error.dropped) debug.errors.push(error.message);   // the tab closed or left the page, so no AI warning
    else { aiError = plainWhy(error); run.aiErrorDisplay=plainWhyDisplay(error); debug.errors.push(`Claude (after the fill): ${error.message}`); await fillWithoutAI(run, before, error.data, questions); }
  } finally { Object.assign(run, {ai, aiError}); }
}

// -> a held result, or updates the summary with only the later AI answers and menus.
// `unanswered`: fields the AI was asked about and did not answer (it failed): the page declines none of them.
async function fillExtraAnswers(run, ai, extra, unanswered = []) {
  const {tab, config, withKit, coverLetter, me, inPage, debug, summary, notClicked, step} = run;
  // Only Claude's answers this time: no contact details or CV again (they're in already).
  const more = await inPage(tab.id, (list, letter, consents, asked) => window.__jobadabraExtensionFill(list, {}, null, letter, consents, asked),
    [extra, withKit ? '' : coverLetter || ai?.cover_letter || '', mayAcceptConsents(config, me), unanswered.map(field => field.field)]);
  if (more?.held) return {held: true, layer: await layerOnTop(tab.id), note: HELD, usd: 0};   // the same, in the later pass
  // Why (3 Jan 2027, the owner's Mac): the first pass ran while the answers were on their way, so its "no answer for this control" was reported for Yes/No questions this pass then filled.
  // What had no answer is this pass's word; its other results stay out, as before.
  if (more?.operated) summary.operated = [...(summary.operated || []).filter(item => item.why !== 'no_answer'), ...(more?.operated || []).filter(item => item.why === 'no_answer')];
  const reach = more?.reach; if (reach) decide('fill', 'answers reached rows', reach).catch(() => {});   // counts only: asked, matched an id, matched by question, none (a page that re-created its controls)
  let clickError = '';
  const combos = config.clickDropdowns !== false ? await clickCombos(tab.id).catch(error => { clickError = plainWhy(error); return []; }) : [];
  debug.laterDropdowns = combos;
  // The run record holds this pass's answers too, the newer one for a field: the app learns from them (desktop/lib/learnings.js fromFill; A254, 23 Dec 2026: only the first pass's were kept).
  const fresh = new Set(extra.map(answer => answer.field));
  debug.answers = [...(debug.answers || []).filter(answer => !fresh.has(answer.field)), ...extra.map(recorded)];
  summary.filled = (summary.filled || 0) + (more?.filled || 0) + combos.filter(c => c.picked).length;
  summary.unfilledRequired = more?.unfilledRequired ?? summary.unfilledRequired;
  // Claude's rows from this pass win: its answers, and the questions it proposed an answer for (no source: shown, never typed; Coop, 9 Oct 2026:
  // dropped here, the first pass's "no answer" stayed, and the site counted a proposal as declined).
  summary.trace = [...(summary.trace || []), ...(more?.trace || []).filter(row => row.source === 'Claude (on the page)' || row.source === 'kit' || row.source === DECLINED || row.reason === PROPOSED || String(row.reason || '').startsWith(WRITTEN) || KIND_REASON.test(String(row.reason || '')))];
  applyCombos(summary.trace, combos);   // the later pass's menus too: the observed reason, not the page's old label
  notClicked(config.clickDropdowns === false ? '"Fill drop-down menus too" is off' : clickError ? `the click failed (${clickError})` : 'the pick never reached it');
  step('filled the AI\'s answers');
}

// -> the scrubbed snapshots of controls left for a mechanical reason.
export async function snapshotFill({tab, config, summary, debug, me, inPage}) {
  // Fields left for a mechanical reason (a widget the extension couldn't operate): a scrubbed HTML snapshot of each,
  // for the fill-failure report's replay test (page/snapshot.js). Your details are passed only to hide them.
  return await inPage(tab.id, (targets, secrets) => window.__jobadabraSnapshots?.(targets, secrets) || {},
    [(summary.trace || []).filter(row => MECHANICAL.some(reason => String(row.reason || '').startsWith(reason))).map(row =>
      ({label: row.label, field: (debug.form || []).find(f => f.label === row.label)?.field || ''})),
    Object.values(me?.contact || config.profile || {}).filter(value => typeof value === 'string')]).catch(() => ({}));
}

// Retypes boxes wiped by the page, then retries real typing through the shared debugger turn.
export async function retryFill({tab, step, inPage}) {
  // A page's own autofill after an upload can empty boxes we typed: they are typed again, once (now, and while the page is watched for 15 s) (page/browser-form-fastpath.js).
  const retyped = await inPage(tab.id, () => window.__jobadabraRetypeWiped?.(15000) || 0).catch(() => 0);
  if (retyped) step(`typed ${retyped} box${retyped === 1 ? '' : 'es'} again that the page emptied`);
  // Rung 0 of the fill ladder: a text box that did not take its answer is typed again for real, one key at a time, and read back (extension/fill-verify.js); same debugger turn as the menus.
  const real = await debuggerTurn(() => typeNotTakenOnTab(tab.id)).catch(() => ({tried: 0, taken: 0}));
  if (real.tried) { step(`typed ${real.taken} of ${real.tried} box${real.tried === 1 ? '' : 'es'} again for real`); decide('fill', 'typed for real a box that did not take its answer', {tab: tab.id, tried: real.tried, taken: real.taken}).catch(() => {}); }
}

// Settles every trace row from the final form and read-back after the fill ladder.
export async function settleFill({tab, config, summary, me, inPage, judged}) {
  // Every field's outcome as the page holds it once all passes are done (extension/trace-settle.js).
  const finalForm = await inPage(tab.id, () => window.__jobadabraDescribeForm?.(true)).catch(() => null);   // settled: a real first choice is an answer
  const gaveUp = await inPage(tab.id, () => window.__jobadabraRetypeGaveUp?.() || []).catch(() => []);
  // Rung 0 of the fill ladder: the one read of every control once the page settled (page/read-back.js), written on each control; the trace takes it, so it says what the panel says.
  const settleStart = Date.now(), readBack = (await inPage(tab.id, () => window.__jobadabraReadBack?.pass() || []).catch(() => [])) || [];   // null: the page went away (a press during the fill)
  if (readBack.length) decide('fill', 'read back after the page settled', {...readBackCounts(readBack), ms: Date.now() - settleStart}).catch(() => {});   // ms: what the settle wait costs (spec budget: <= +1 s on a clean page)
  await logFillAttempts(tab, inPage);
  const lastRead = (await climbFill(tab, config, {turn: debuggerTurn, typeReal: typeNotTakenOnTab}).catch(() => null))?.readBack || readBack;   // the fill ladder's repair (test switch only) and the read after a late retype (ladder/fill-climb.js)
  summary.trace = settleTrace(summary.trace || [], Array.isArray(finalForm) ? finalForm : [], gaveUp, Array.isArray(lastRead) ? lastRead : [], (me?.resume || config.resume)?.name || '');
  const files = Array.isArray(lastRead) && lastRead.some(row => row?.type === 'file') || await inPage(tab.id, () => (window.__jobadabraUpload?.slots?.() || []).length > 0 || document.querySelectorAll('input[type=file]').length > 0).catch(() => true);   // a page that cannot be read keeps its CV row
  if (Array.isArray(finalForm)) summary.trace = withoutCvOnOtherPages(summary.trace, {page: judged, fields: finalForm, contact: summary.contact || 0, files: files !== false});
  if (Array.isArray(finalForm)) summary.unfilledRequired = finalForm.filter(row => row.required && !row.filled && !(row.field === 'resume' && summary.resumeAttached)).length;   // after trusted picks: the same settled form as the trace
}

// Logs drained control attempts and their counts without applicant values.
async function logFillAttempts(tab, inPage) {
  for (const spent of await inPage(tab.id, () => window.__jobadabraAttempts?.drain() || []).catch(() => []) || []) { decide('fill', 'a control used its tries: left for the person', {kind: spent.kind, tries: spent.tries}).catch(() => {}); controlDoor({rung: 0, signal: 'stalled', reason: 'tries', tried: spent.tries}, decide); }   // once per control (page/attempts.js)
  const tries = await inPage(tab.id, () => window.__jobadabraAttempts?.summary() || null).catch(() => null);
  if (tries && Object.keys(tries.byTries).length) decide('fill', 'tries per control', tries).catch(() => {});   // measures the attempt log's cap (spec amendment 1): counts only
}

/** `read` (the page's field values) if it answers within `wait` ms, else []: a slow or hung page never holds the run back; its values then read "Not recorded". */
export const heldValues = (read, wait = 1000) => new Promise(done => {
  const timer = setTimeout(done, wait, []);
  read.then(values => { clearTimeout(timer); done(values || []); }, () => { clearTimeout(timer); done([]); });
});

// Marks and records the settled fill, then arms the same late-retype record update.
export async function reportFill({tab, config, summary, debug, ai, aiError, useAI, withKit, startedAt, me, inPage, event, job, snapshots, usesApp, hasKit, kitRead, kitStopped}) {
  // One anonymous record of this fill for the learning digest (fill-card.js: counts and fixed words), and its id on the page so
  // the panel can add, at Submit, what you answered yourself.
  summary.card = fillCard({id: crypto.randomUUID(), trace: summary.trace || [], form: debug.form || [],
    sent: debug.sentToClaude || [], ai, aiError, useAI, kit: withKit, version: debug.version, startedAt});
  await markCauses(inPage, tab.id, summary.card);   // each left control carries its cause for the panel (ladder/control-marks.js)
  // Only into the page this fill filled: a tab that moved on (the sign-up's form) shows another page, whose own fill writes its own mark (extension/one-fill.js).
  if (stillOnPage(tab.url, await addressNow(tab.id))) await inPage(tab.id, markCardId, [summary.card.id]).catch(() => {});
  // What the page holds now, for the person's own record only: in the run's body and nowhere else (never the fill's result, which other code reads and logs).
  const [values, chosen] = stillOnPage(tab.url, await addressNow(tab.id)) ? await Promise.all([heldValues(inPage(tab.id, () => window.__jobadabraFieldValues?.() || [])), heldValues(inPage(tab.id, () => window.__jobadabraTakeChain?.() || []))]) : [[], []];
  event('fill-done', {filled: summary.filled || 0, left: (summary.todo || []).length});
  // One row in 🎏 Job Apply — Agent Runs (Agent = Extension), comparable with the agent runs there.
  const runBody = {url: job, pageUrl: tab.url, started: startedAt.toISOString(),
    ended: new Date().toISOString(), fields: summary.filled || 0, unfilled: summary.unfilledRequired || 0, usd: ai?.usd || 0, billed_to: ai?.billed_to || '',
    values: [...values, ...((me?.resume || config.resume)?.name && summary.resumeAttached ? [{label: 'CV', value: (me?.resume || config.resume).name}] : [])],
    private: await privateLabels(tab), kit: withKit, todo: (summary.todo || []).slice(0, 8), trace: summary.trace || [], snapshots: snapshots || {}, debug: {...debug, aiUsd: ai?.usd || 0}};
  const logged = apiFor(tab.id, config, '/extension/run', {method: 'POST', body: JSON.stringify(runBody)})
    .then(done => { if (done?.url) chrome.storage.session.set({[`run:${tab.id}`]: done.url}); if (done?.id) keepRun(tab, done.id, job); return done; }).catch(() => null);
  // How each answer came about, with its values: to the app on this computer only, never the run record (it may be the person's Notion) or a Worker. Not waited for.
  if (usesApp(config)) apiFor(tab.id, config, '/extension/answer-chain', {method: 'POST', body: JSON.stringify({url: job, pageUrl: tab.url, private: runBody.private,
    fields: chainOf({page: chosen, trace: runBody.trace, values, kit: kitRead, stopped: kitStopped, hasKit, sent: debug.sentToClaude, ai, aiError, useAI})})}).catch(() => {});
  // The record was sent: a box the page empties after this and the retype types again updates it once (ladder/record-update.js): the log line, and that run's row when the store gave an id.
  let sentTrace = runBody.trace;
  armRecordUpdate(tab.id, {page: tab.url, trace: sentTrace, resumeName: (me?.resume || config.resume)?.name || '', inPage, decide, onUpdate: async next => {
    const id = (await logged)?.id, before = sentTrace; sentTrace = next;
    if (id) apiFor(tab.id, config, '/extension/run', {method: 'POST', body: JSON.stringify(runUpdateBody({...runBody, snapshots: {}}, before, next, String(id)))}).catch(() => {});
  }});
}
