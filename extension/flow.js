// One fill run on a tab: read the form, get answers (AI and/or the drafted kit), fill, report.
// Shared by the popup (the tab you're on) and the background worker (tabs the app opens to fill).
import {keepPrivate} from './run-row.js';
import {authoredError} from './display-errors.js';
import {cacheDesktopLocale} from './i18n.js';
import {createBackgroundSession} from './background-session.mjs';
import {prepareFillPage, resolveFillContact, resolveFillAnswers, recordFillForm, rememberedFillChoices, fillKnownFields} from './fill-tab-inputs.js';
import {noteFirstFill, chooseFillMenus, fillLaterAnswers, snapshotFill, retryFill, settleFill, reportFill} from './fill-tab-finish.js';
import {KEY, jobQuery, sessionOf} from './tab-identity.js';
import {attachDebugger, detachDebugger} from './stop-state.js';
import {StepTimeout, within} from './step-bound.js';
import {askEnded, askStarted} from './ladder/silence.js';
import {ASKING_MAX, PATIENCE, clickCombo} from './combo-click.js';
import {selectForReplacement} from './text-replace.js';
import {keysFor} from './fill-verify.js';
import {kitForForm, kitStance, oldValues, withoutOurMarks} from './tab-pages.js';
import {driving} from './input-gap.js';
import {PAGE_FILES} from './page-files.js';
import {offeredKit, withoutKitDrafts} from './drafts-later.js';
import {closeLeftOpen, noteNotClosed} from './left-open.js';
import {hasEarly, keepEarly} from './early-answers.js';
import {PERSONAL, contextRows, openRows, withShown} from './filled-context.js';   // what the form already answers goes with the questions (A157)
import {decide, span} from './log.js';
import {guarded} from './read-gen.js';   // the one guard for every AI answer applied to a page (a newer judgment of the same page, a page left)
import './popup-guard.js';   // the worker's answer to the page's gate (page/guard-gate.js)
import {readReply} from './ai-reply.js';   // the AI's reply checked in one place; error texts a person sees
import {mayAcceptConsents, readFillSettings, withValues, readingsAsked, readingOnly, twoWay} from './fill-settings.js';   // the fill switches, asked from the app (Settings → Apply → Filling)
import {verdictFields} from './eligibility-verdict.js';   // a cycle (log.js reads settings from here) that ES modules allow: both use the other only at run time
export const JOB_SITES = [
  'https://*.greenhouse.io/*', 'https://jobs.lever.co/*', 'https://jobs.ashbyhq.com/*',
  'https://*.myworkdayjobs.com/*', 'https://*.smartrecruiters.com/*', 'https://apply.workable.com/*',
  // Employer application sites common in Switzerland and Europe (a job board's Apply often leads there).
  'https://*.successfactors.eu/*', 'https://*.successfactors.com/*', 'https://*.jobs.personio.de/*', 'https://*.jobs.personio.com/*', 'https://*.teamtailor.com/*',
  'https://*.recruitee.com/*', 'https://*.softgarden.io/*', 'https://*.umantis.com/*', 'https://*.taleo.net/*', 'https://*.icims.com/*', 'https://*.bamboohr.com/*',
];

// "Fill drop-down menus too": searchable dropdowns (Greenhouse react-select) open only for real input, so
// the extension clicks each armed one through Chrome's debugger (trusted input; Chrome shows a debugging
// bar meanwhile); the page script then picks the kit's answer in the opened menu. Returns how many got picked.
// One at a time: a second call (the app's own ask for one field, the later pass) while a slow type-to-search menu is still being typed waits its turn,
// instead of failing on "Another debugger is already attached" and leaving the menu empty.
let comboQueue = Promise.resolve();
export function clickCombos(tabId) {
  return debuggerTurn(() => clickCombosNow(tabId));
}
// One debugger user at a time on this worker (the menus' clicks, the real typing of fill-verify.js, the fill ladder's repair clicks: ladder/fill-climb.js).
export function debuggerTurn(work) {
  const turn = comboQueue.then(work);
  comboQueue = turn.catch(() => {});
  return turn;
}
// Every awaited step of the clicks has a deadline, and a whole menu too: a control that never answers is given up on, the rest of the fill goes on (step-bound.js).
// Why (#4298, 14 Nov 2026): the plan path's AI pick took 18.4-26.7 s a menu (20 s cut the 26.7 s one before its answer); combo-click.js leaves the AI's time out of its
// 30 s cap and gives it its own budget (ASKING_MAX), so the whole menu may take that cap, the budget and one pick that started just inside it.
const STEP_MS = {attach: 8000, page: 8000, mouse: 8000, type: 8000, choose: 45000};
STEP_MS.combo = PATIENCE.hard + 5000 + ASKING_MAX + STEP_MS.choose;
// Menus given up on in this fill (a timeout, or the ceiling): a later pass does not wait on the same menu again, so one control costs the fill one wait, not one per pass (tab -> labels).
const givenUp = new Map();
export const forgetGivenUp = tabId => { givenUp.delete(tabId); };
export const gaveUpOn = tabId => [...(givenUp.get(tabId) || [])];   // the labels of the menus this tab's fill stopped waiting on (fill-flow.js hands a required one to the person)
const giveUp = (tabId, label) => { if (!givenUp.has(tabId)) givenUp.set(tabId, new Set()); givenUp.get(tabId).add(label); };
// Did the page pick what it was asked for? (8 Oct 2026: an automatic click selected the item after "Suisse".) A yes/no, never the value; null: nothing was picked.
// Why (A243, 23 Dec 2026, seen live): an option the app's AI chose as meaning the same was called "another choice", so the drawer said the form took nothing while it held it. A catch-all is still no match here.
const tookAsked = (picked, last) => { const plain = text => String(text).trim().toLowerCase(); return !picked || !last ? null : last.same === true || last.kind === 'meaning' || plain(last.asked) === plain(last.got); };
/** Which sort of pick it was and what the list took (A243); nothing when nothing was picked. */
const pickedAs = (picked, last) => (picked && last ? {kind: last.kind || '', chose: last.got || ''} : {});
/** The app's answer for a menu's choices: the option, and for a search box also what to type in it next (page/fill-menus.js searchFor). */
const chosenOf = (reply, searchable) => (searchable ? {choice: reply?.choice || '', ...(reply?.catchAll === true ? {catchAll: true} : {}), searches: Array.isArray(reply?.searches) ? reply.searches.slice(0, 3) : []} : reply?.choice || '');
// Before the next menu and at the end: no list of ours stays over the form (left-open.js).
const clearLists = async (page, click, tab) => { const was = await closeLeftOpen(page, click); if (was) decide('fill', was.how === 'not closed' ? 'a list we opened could not be closed' : 'a list we opened stood open: closed', {tab, ...was}).catch(() => {}); return was; };
/** The same after the menus were only read (page/menu-lists.js), before anything is filled: the page's own way first, Chrome's real press only when that is not enough. */
export const clearReadLists = ({id: tabId, url}) => debuggerTurn(async () => {
  const page = (func, args = []) => inPage(tabId, func, args);
  if ((await page(() => window.__jobadabraLeftOpen?.() ?? null))?.closed !== false) return;
  await attachDebugger(tabId);
  try {
    const mouse = (type, x, y) => chrome.debugger.sendCommand({tabId}, 'Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: 1});
    const was = await clearLists(page, (x, y) => driving(tabId, async () => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await mouse(type, x, y); }), tabId);
    if (was?.how === 'not closed') await noteNotClosed(chrome.storage.local, url);
  } finally { await detachDebugger(tabId); }
});
/** How the phone and its country stand after the picks, in code words (page/phone-country.js): a number under another country's code is seen on any install (A301, 24 Dec 2026). */
async function notePhone(page, tab) {
  const stands = await page(() => window.__jobadabraPhoneCheck?.());
  if (stands) decide('fill', 'the phone and its country read back', {tab, ...stands}).catch(() => {});
}
/** One menu's page, click, type and AI-pick tools, each step with its deadline; `run.over` stops whatever is still running behind a menu that was given up. */
function comboTools(tabId, clock) {
  const run = {over: false}, target = {tabId};
  const bound = (label, fn) => (...args) => { if (run.over) return Promise.reject(new Error('given up')); clock.steps += 1; const at = Date.now(); clock.last = {label, at, done: 0}; const mine = clock.last; return within(STEP_MS[label], label, () => fn(...args)).finally(() => { mine.done = Date.now(); if (Date.now() - at > 1500) decide('fill', 'a dropdown step was slow', {step: label, ms: Date.now() - at}).catch(() => {}); }); };
  const page = bound('page', (func, args = []) => chrome.scripting.executeScript({target: {tabId}, world: 'MAIN', func, args})
    .then(([r]) => r?.result));
  const mouse = bound('mouse', (type, x, y) => chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent',
    {type, x, y, button: 'left', clickCount: 1}));
  const click = async (x, y) => { if ((await page((px, py) => globalThis.__jobadabraAim?.hits(px, py) !== false && globalThis.__jobadabraSubmitPress?.markAt(px, py), [x, y]).catch(() => true)) === false) { decide('fill', 'a press was not made: its control is not at that point', {tab: tabId, step: 'menu'}).catch(() => {}); return; } await driving(tabId, async () => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); }); };   // the extension's own press: marked first (page/submit-press.js markAt)
  // A type-to-search box (page/fill-menus.js typeToSearch): the text typed over the box's content for real, and the AI's pick by meaning among the options it showed.
  const type = bound('type', (text, keys = false) => driving(tabId, async () => {
    await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 4, commands: ['selectAll']});
    await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 4});
    // A suggest-only box (page/suggest-box.js) is typed the way a person types: each character a real key event (its key press AND its input), whichever of the two its search listens to.
    if (keys) { for (const char of [...String(text)]) for (const key of keysFor(char)) await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', key); return; }
    await chrome.debugger.sendCommand(target, 'Input.insertText', {text});
  }));
  const choose = bound('choose', async ({label, asked, choices, searchable = false, tried = [], consent = false}) => {
    const config = await settings().catch(() => null), reply = config ? await apiFor(tabId, config, '/extension/pick-choice', {method: 'POST', body: JSON.stringify({label, value: asked, options: choices, searchable, tried, consent})}).catch(() => null) : null;
    return chosenOf(reply, searchable);
  });
  return {run, page, click, type, choose};
}
/** What is logged when a menu's pick never answered: which step, and where the time went. */
function noteStall(spot, error, {steps, last}, marks) {
  decide('fill', 'a dropdown did not settle: given up', {step: error instanceof StepTimeout ? error.step : 'error', ms: error.ms ?? 0, field: spot.label.slice(0, 60), steps, last: last?.label || '', lastAgo: last ? Date.now() - last.at : 0, lastDone: !!last?.done, marks: marks.slice(-14).join(' ')}).catch(() => {});
}
/** One menu's row from what its pick observed; a capped wait is not repeated, and a choice not shown is logged. */
function menuRow(tabId, spot, outcome, started) {
  const {picked, last} = outcome;
  if (outcome.capped && !outcome.picked) giveUp(tabId, spot.label);
  if (outcome.capped) decide('fill', 'a dropdown kept the wait going: stopped waiting', {tab: tabId, field: spot.label.slice(0, 60), ms: Date.now() - started}).catch(() => {});
  const matched = tookAsked(picked, last);
  // What was observed for this menu (fill card reasons: opened, found, selectedAfter, trusted), never assumed.
  if (!picked && last && last.found === false) decide('fill', 'a menu showed no choice that matched', {tab: tabId, field: spot.label.slice(0, 60), choices: last.choices || [], peek: last.peek || ''}).catch(() => {});   // the form's wording, not the answer
  return {label: spot.label, picked, matched, ...pickedAs(picked, last), ms: Date.now() - started, seen: last?.seen ?? null, opened: last?.opened ?? null, found: last?.found ?? null, selectedAfter: last?.selectedAfter ?? null, trusted: last?.trusted ?? null};
}
async function clickCombosNow(tabId) {
  const clock = {last: null, steps: 0};
  let stalled = 0;   // stalled: ms this pass lost to menus that never answered, never more than one whole menu's limit
  // Each menu gets its own tools: the work still running behind a menu that was given up stops at its next step, and the menus after it are still picked.
  const target = {tabId}, results = [];
  let tools = comboTools(tabId, clock);
  if (!(await tools.page(() => window.__jobadabraArmedCount?.() || 0))) return results;
  await within(STEP_MS.attach, 'attach', () => attachDebugger(tabId));
  const skip = [];   // the ids of the menus passed over in this pass (page/fill-menus.js __jobadabraNextCombo): never a count, a disarmed one shifted the rest
  try {
    for (let i = 0; i < 40 && stalled < STEP_MS.combo; i++) {
      const {run, page, click, type, choose} = tools;
      const spot = await page(n => window.__jobadabraNextCombo(n), [skip]);
      if (!spot) break;
      if (givenUp.get(tabId)?.has(spot.label)) { skip.push(spot.id); results.push({label: spot.label, picked: false, gaveUp: true, ms: 0}); continue; }
      const started = Date.now();
      let outcome;
      const marks = [];
      try { outcome = await within(STEP_MS.combo - stalled, 'dropdown', () => clickCombo({page, click, spot, skip, type, choose, marks})); }
      catch (error) {   // this menu never settled (a suggest-only box whose list never opens): given up, the others and the late answers go on
        run.over = true;
        stalled += Date.now() - started;
        giveUp(tabId, spot.label);
        noteStall(spot, error, clock, marks);
        results.push({label: spot.label, picked: false, matched: null, ms: Date.now() - started, gaveUp: true, opened: null, found: null, selectedAfter: null, trusted: null});
        skip.push(spot.id);
        tools = comboTools(tabId, clock);
        await clearLists(tools.page, tools.click, tabId).catch(() => {});
        continue;
      }
      const row = menuRow(tabId, spot, outcome, started);
      results.push(row);
      if (!row.picked) skip.push(spot.id);
      await clearLists(page, click, tabId);
    }
    // A phone widget whose country was just picked: type the number for real, so the form registers it.
    const {page, click} = tools;
    const phone = await page(() => window.__jobadabraPhoneSpot?.());
    if (phone) {
      await click(phone.x, phone.y);
      const typed = await driving(tabId, async () => {
        if (!await selectForReplacement(page, phone.field)) return false;
        await chrome.debugger.sendCommand(target, 'Input.insertText', {text: phone.text});
        return true;
      });
      results.push({label: 'Phone (typed for real)', picked: typed, ms: 0});
    }
    await clearLists(page, click, tabId);
    await notePhone(page, tabId);
  } finally {
    await detachDebugger(tabId);
  }
  return results;
}

// The approved cover letter PDF travels inside the resume argument: the page helper attaches it to a file input labelled Cover letter.
const withLetterFile = (resume, file, status, theirs = {}) => ({...(resume || {}), ...theirs, ...(file ? {coverLetterFile: file} : {}), ...(status ? {coverLetterStatus: status} : {})});

// The connection (and the e2e harness's ladderAct, ladder/fill-climb.js). The fill switches are not here: they are the app's (withFillSettings below; owner, 8 Dec 2026).
export async function settings() {
  return chrome.storage.local.get(['workerUrl', 'token', 'profile', 'resume', 'ladderAct']);
}
/** A copy of config with the app's four fill switches (checkEligibility, clickDropdowns, acceptConsents, testMode: fill-settings.js); every fill path starts from it. tabId: the tab whose silent clock stands still meanwhile. */
export async function withFillSettings(config, tabId = null) {
  const [values, {backgroundOwner}] = await Promise.all([
    readFillSettings({storage: chrome.storage.local, ask: (path, init) => apiFor(tabId, config, path, init)}),
    chrome.storage.local.get('backgroundOwner'),
  ]);
  const session = backgroundOwner && await sessionOf(tabId);
  const row = session && await createBackgroundSession({chrome}).inspect(session);
  return withValues({...config, ...(session ? {fillSession: session} : {}), ...(row?.resumed === true ? {resumed: true} : {}), ...(row?.reopened === true ? {reopened: true} : {})}, values);
}

// The Jobadabra Mac app gives its connection to this extension only (it checks the extension's ID).
export const APP = 'http://127.0.0.1:47111';
export const NOT_CONNECTED = "the Jobadabra app didn't accept this extension, even after reconnecting";
export const NO_APP = "can't reach the Jobadabra app: is it open?";
/** Whether this connection is the app on this computer, and not a Worker: what may hold the person's answers goes to the app only. */
export const usesApp = config => !config.workerUrl || config.workerUrl.startsWith(APP);
// Connect to the app (the Settings button, and by itself whenever the app turns the token down).
export async function pair() {
  const response = await fetch(`${APP}/extension/pair`);
  if (!response.ok) throw authoredError(`the app answered ${response.status}`,'error.appStatus',{status:response.status});
  const {url, token, displayLocale} = await response.json();
  await cacheDesktopLocale(chrome.storage.local, displayLocale).catch(() => {});
  await chrome.storage.local.set({workerUrl: url, token});
  await Promise.resolve().then(() => chrome.storage.local.remove('extensionLanguage')).catch(() => {});   // the extension follows the app's language (owner, 8 Dec 2026): an older page's own pick is dropped
  return {workerUrl: url, token};
}

// A call to the app (or your own Worker). The app's token changes when it's reinstalled, reset or switched to
// another Notion workspace: a 401 from the app reconnects once and retries, so the user never has to.
// tabId: the tab whose silent dead-end clock stands still while this ask is out (ladder/silence.js); none: a tab-less ask pauses nothing. Use apiFor on the fill path.
export async function api(config, path, init = {}, retry = true, tabId = null) {
  const ask = askStarted(tabId);
  // Why (30 Oct 2026, ap): trace only the page-kind transport and guarded browser reads; other routes keep their existing path.
  const trace = (name, run) => path === '/extension/page-kind' ? span(`page-kind ${tabId} ${name}`, run) : run();
  const once = () => guarded(tabId, path, init, () => apiCall(config, path, init, retry, trace), (what, fields) => decide('fill', what, fields), trace);
  try {
    return await once();
  } catch (error) {
    // Why (Sentry JOBADABRA-APP-40, 18 Dec 2026): an update quits the app and opens the new version ~20 s later; a fill's ask in that gap was a fill error (Sentry, Telegram).
    // A fill's ask (one with its tab) whose connection was refused (fetch's TypeError: the request never reached the app, so asking again repeats nothing) waits for the app to answer
    // again and goes on. Any other error, or an app that answers at once (it never went away: a timeout, an abort), is the error it was; so is an app away past APP_BACK (review of #4873).
    if (tabId === null || error?.status || !usesApp(config) || !(error instanceof TypeError) || await appAnswers() || !(await appBack())) throw error;
    decide('fill', 'the app was away (a restart): it answers again, the fill goes on', {tab: tabId, path});
    return await once();
  } finally { askEnded(ask); }
}
/** How long a fill waits for the app to answer again after it went away (an update's restart took ~20 s), and how often it looks. A test shortens both. */
export const APP_BACK = {waitMs: 60 * 1000, every: 2000};
/** -> whether the app answers again within APP_BACK.waitMs: any HTTP answer means it is up (no route is needed, nothing is paired). */
export async function appBack() {
  const until = Date.now() + APP_BACK.waitMs;
  while (Date.now() < until) {
    await new Promise(resolve => { setTimeout(resolve, APP_BACK.every); });
    if (await appAnswers()) return true;
  }
  return false;
}
// -> whether the app answers now (any HTTP answer).
const appAnswers = () => fetch(`${APP}/extension/pair`).then(() => true, () => false);
export const apiFor = (tabId, config, path, init = {}) => api(config, path, init, true, tabId);
async function apiCall(config, path, init, retry, trace) {
  if (usesApp(config) && !config.token) Object.assign(config, await pair());
  const response = await trace('fetch', () => fetch(`${config.workerUrl.replace(/\/$/, '')}${path}`, {
    ...init, headers: {Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json', ...(init.headers || {})},
  }));
  if (response.status === 401 && retry && usesApp(config)) {
    const fresh = await pair().catch(() => null);
    if (fresh && fresh.token !== config.token) return apiCall(Object.assign(config, fresh), path, init, false, trace);
  }
  const data = await trace('json', () => response.json()).catch(() => ({}));
  if (response.ok && usesApp(config) && path === '/extension/review') await cacheDesktopLocale(chrome.storage.local, data.displayLocale).catch(() => {});
  if (!response.ok) throw Object.assign(response.status === 401 ? authoredError(NOT_CONNECTED,'error.notConnected') : new Error(data.error || `HTTP ${response.status}`), {status: response.status, data});
  return data;
}

/** What permit-wait-page.js sets when it loads (it uses this module, so this one cannot import it): note(tab, answers, rows, labels) keeps a held permit question; again(tab) asks it once its place is chosen. Nothing by default. */
export const permitHooks = {note: async () => {}, again: async () => {}};
/** Runs `func(...args)` in the tab's own page (MAIN world) -> its result; rejects when the tab is gone. */
export const inPage = (tabId, func, args = []) => chrome.scripting.executeScript({target: {tabId}, world: 'MAIN', func, args})
  .then(([result]) => result?.result, error => {
    // Only classify a closure from Chrome's scripting API, never from an AI or page response.
    if (String(error?.message || '').replace(/\.$/, '') === `No tab with id: ${tabId}`) {
      throw Object.assign(new Error('the form tab closed'), {dropped: true});
    }
    throw error;
  });

// useAI: ask the Worker to answer every open field. force: fill even when the AI says you're not eligible.
// onStep(text): what's happening now, for the popup and the on-page panel.
// Claude's reply for a tab (answers + eligibility), kept for the tab's session so the popup shows the result of
// an automatic fill and "Fill anyway" reuses the answers instead of asking (and paying) again.
const cacheKey = tab => `fill:${tab.id}`;
// open: the questions this fill would ask. A reply is reused only for a form it was asked about: a single-page app keeps one address from sign-in to the form, and the
// sign-in page's reply (a password) was taken for the form's own (16 Oct 2026, Workday My Information: its questions were never asked).
// testMode: the app's switch for this fill (withFillSettings): a reply asked in the other mode is not reused.
export async function cachedAI(tab, open = null, testMode = false) {
  const entry = (await chrome.storage.session.get(cacheKey(tab)))[cacheKey(tab)];
  if (!entry || entry.url !== tab.url.split('#')[0] || !!entry.test !== !!testMode) return null;
  const asked = new Set(entry.asked || (entry.ai?.answers || []).map(a => a.field));
  return !open || open.every(f => asked.has(f.field)) ? entry.ai : null;
}
export function forgetAI(tab) { return chrome.storage.session.remove(cacheKey(tab)); }
// The form as the AI is told about it: its fields and its checkbox questions (page scripts loaded).
const readForm = tab => inPage(tab.id, async () => {
  const flat = await window.__jobadabraDescribeForm();
  if (!Array.isArray(flat)) return null;
  const groups = window.__jobadabraCheckboxQuestions();
  const members = new Set(groups.flatMap(group => group.members));
  return [...flat.filter(row => row.type !== 'checkbox' || row.legal || !members.has(row.field)),
    ...groups.map(({boxes: _boxes, members: _members, ...group}) => group)];
});
// Keep custom dropdowns in the same control kind for the request and the later form read.
export const answerFieldType = ({type, custom}) => custom ? 'combobox' : type;

// What goes to Claude is only what nothing else answers: not a field the kit covers (answered, or left empty on purpose: an optional question it
// chose to skip), not your contact details and CV (the app's, filled by the fill itself), not a file. A form the kit was drafted from needs no call.
// The filled questions read with a list of open ones, kept beside that very list, so every caller's askAnswers sends them along without being handed them.
const givenWith = new WeakMap();
// `wanted`: only these rows are asked (what a pick opened); what the form holds still goes with them, so "please specify" is read beside the choice that opened it.
async function openQuestions(tab, form, kitAnswers, me, config, wanted = () => true) {
  const consentsOn = mayAcceptConsents(config, me);
  const fromKit = new Set(kitAnswers.filter(a => !consentsOn || a.category !== 'legal').map(a => a.field).filter(Boolean));
  const contact = new Set((await inPage(tab.id, (rows, profile) => window.__jobadabraProfileEntries(rows, profile).map(e => e.field),
    [form || [], me?.contact || config.profile || {}]).catch(() => [])) || []);
  const eligible = (form || []).filter(f => !f.filled && f.type !== 'file' && (f.legal ? consentsOn || twoWay(f) : !fromKit.has(f.field)) && !PERSONAL.test(f.field)).map(row => ({field: row.field, label: row.label, type: answerFieldType(row), required: row.required, options: row.options, ...(row.hint ? {hint: row.hint} : {}), ...(row.multiple ? {multiple: true} : {})}));
  const ask = [...new Map(eligible.map(field => [field.field, field])).values()];
  // Why (#2200; 30 Oct 2026, owner): contact boxes go to the AI only beside other questions that need it, and only such a list gets the form's filled context (A157, 22 Dec 2026); triage's saved-facts check reads the same profile-covered ids without changing that call rule; what a pick opened is asked alone under the same rule (`wanted`).
  const open = ask.some(f => !contact.has(f.field)) ? ask.filter(wanted) : [];
  const given = open.length ? contextRows(form, contact) : [], waiting = open.length ? openRows(form, open, contact) : [];   // what the form already answers, short and plain, and what it has not, goes with these questions (filled-context.js)
  if (given.length || waiting.length) givenWith.set(open, {filled: withShown(given, given.length ? await inPage(tab.id, ids => Object.fromEntries(ids.map(id => [id, window.__jobadabraReadBack.shownFor(id)])), [given.map(f => f.field)]).catch(() => ({})) : {}), waiting});
  if (!consentsOn) readingsAsked.set(open, new Set((form || []).filter(f => f.legal && twoWay(f)).map(f => f.field)));
  return {fromKit, contact, open};
}
// Claude's answers for a fill, or the news that they were dropped: the app call gives null when the tab had left the page the answer was asked for (read-gen.js), and the fill went on to read
// null.answers (beta 17 Oct 2026, "Cannot read properties of null (reading 'answers')" shown as "Claude did not answer"). A dropped answer is no error of the fill: the next read of the page asks again.
export function answersOrDropped(ai) {
  if (!ai) throw Object.assign(new Error('the tab left this page before Claude answered'), {dropped: true});
  return ai;
}
// An unreadable reply (ai-reply.js) is asked again once, then fails: never kept as sure; the fill goes on without it.
// `beside`: a fill's own ask, which takes its drafted answers in a second reply (drafts-later.js); a read that only plans waits for them.
// `kitDrafts`: the kit's own texts, read in that same check (withoutKitDrafts).
const askAnswers = async (tab, config, open, beside = true, kitDrafts = []) => {
  const {filled = [], waiting = []} = givenWith.get(open) || {};
  const body = JSON.stringify({url: tab.url, fields: open, page_text: await inPage(tab.id, () => window.__jobadabraPageText()), test: !!config.testMode, ...(beside ? {drafts_later: true} : {}), ...(kitDrafts.length ? {kit_drafts: kitDrafts} : {}), ...(filled.length ? {filled_fields: filled} : {}), ...(waiting.length ? {unanswered_fields: waiting} : {})});
  const ask = () => apiFor(tab.id, config, '/extension/answer', {method: 'POST', body}).then(readReply).then(async answered => {
    const reply = readingOnly(answered, readingsAsked.get(open));
    await keepPrivate(tab, reply?.private_fields, [...open, ...filled, ...waiting]);
    await permitHooks.note(tab, reply?.answers, open, Object.fromEntries([...filled, ...waiting].map(row => [row.field, row.label])));   // a permit question held for the form's place (permit-wait.js)
    return reply;
  });
  return ask().catch(error => { if (!error.unreadable) throw error; decide('fill', 'Claude reply unreadable: asking again once', {fields: open.length}); return ask(); });
};
// Shared read-only preparation: the scripts define readers and operators but invoke no fill or click.
async function prepareAnswerPage(tab, config) {
  await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', func: () => { window.__jobadabraNoGuard = true; }});
  await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', files: PAGE_FILES});
  try {   // the label meanings, as the fill loads them, so both read the form alike
    const packs = await apiFor(tab.id, config, '/extension/aliases', {method: 'POST', body: '{}'});
    await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', args: [Array.isArray(packs?.aliases) ? packs.aliases.slice(0, 2000) : []], func: aliases => { window.__jobadabraAliases = aliases; }});
  } catch { /* aliases are a bonus */ }
}

/**
 * Plan answers for a triage read using the fill's own readers and contact partition; returns {form, contactFields, answers}.
 * Invariants: never invokes a fill, upload or input operation; a dropped answer stays null, and failures propagate to the read's report/close path.
 */
export async function planAnswers(tab, connection) {
  const config = await withFillSettings(connection, tab.id);
  const me = await apiFor(tab.id, config, `/extension/me?${await jobQuery(tab, tab.url.split('#')[0])}`);
  await prepareAnswerPage(tab, config);
  const form = await readForm(tab);
  const {open, contact} = await openQuestions(tab, form, [], me, config);
  const ai = open.length ? await askAnswers(tab, config, open, false) : {answers: []};
  return {form, contactFields: contact, answers: ai?.answers ?? null};
}

// A page that already shows a form (fill-flow.js consider): its open questions go to the AI now, beside the page-kind ask; the fill takes the answer
// if this page is filled as a form with the same questions (early-answers.js). Not with a kit (Claude answers after that fill) or a cached answer.
export async function askEarly(tab, connection, jobUrl = '') {
  // Why (30 Oct 2026, owner): reads plan only after the judge calls the form usable, never speculatively beside the page-kind ask.
  const session = await sessionOf(tab.id);
  if (session && (await createBackgroundSession({chrome}).inspect(session))?.mode === 'read') return false;
  if (hasEarly(tab.id, tab.url)) return false;
  const config = await withFillSettings(connection, tab.id);
  const job = await jobQuery(tab, (jobUrl || tab.url).split('#')[0]);
  const [kit, me] = await Promise.all([apiFor(tab.id, config, `/extension/kit?${job}`).catch(error => (error?.status === 404 ? {} : null)),
    apiFor(tab.id, config, `/extension/me?${job}`).catch(() => null)]);
  if (!kit) return false;   // the kit could not be read, so nothing is asked early (only a 404 is "no kit")
  if (kitStance({kitAnswers: kit?.kit?.answers || [], hasKit: !!kit?.kit}).withKit) return false;
  await prepareAnswerPage(tab, config);
  const form = await readForm(tab), {open} = await openQuestions(tab, form, [], me, config);
  // A menu that lists its choices only while open is read by the fill (page/menu-lists.js), never here: asked now, its question would go out without them, so the fill asks.
  const unlisted = new Set((form || []).filter(row => row.unlisted).map(row => row.field));
  if (open.some(row => unlisted.has(row.field))) return false;
  if (!open.length || await cachedAI(tab, open, config.testMode)) return false;
  keepEarly(tab.id, tab.url, open, askAnswers(tab, config, open));
  return true;
}

// jobUrl: the posting the kit belongs to, when the form lives elsewhere (a job board's Apply led to the employer's site).
// me: your contact details and CV when already fetched (the panel prefetches them), so the fill starts at once.
// The page scripts a fill needs, in order (also loaded for one field's "Use" from the app: fill-flow.js).
export {PAGE_FILES};   // extension/page-files.js
// Runs one fill through preparation, answers, typing, verification and reporting in that order.
// `judged`: how this page was judged (account.js judgedPage), read by the caller before the fill: the tab may show another page by its end.
export async function fillTab(tab, connection, {useAI = true, force = false, kitAnswers = [], hasKit = false, onStep = () => {}, reuse = true, coverLetter = '', jobUrl = '', me: early = null, judged = {}} = {}) {
  const startedAt = new Date();
  const config = await withFillSettings(connection, tab.id);   // the app's switches, read once per fill
  const askedAnyway = force;   // the person's "Fill anyway", kept before a kit turns force on (the log line names who passed a "not eligible": eligibility-verdict.js)
  const job = (jobUrl || tab.url).split('#')[0];
  chrome.storage.session.set({[KEY.job(tab.id)]: job, [KEY.from(tab.id)]: job});
  // A191: the tab's own session goes with the event: a form reopened after a restart stands on another address than its job.
  const owner = await sessionOf(tab.id);
  const event = (type, extra = {}) => apiFor(tab.id, config, '/extension/event', {method: 'POST',
    body: JSON.stringify({type, url: job, session: owner, tab: tab.id, ...extra})}).catch(() => {});
  event('fill-started');
  // A kit exists for this job (drafted when it was prepared, its eligibility already judged) even when none of its answers
  // matches this form's fields: the form's own questions are only visible now, so Claude answers those after the fill, but the
  // eligibility stop is not asked again (2 Oct 2026: a ready kit still waited 10-30 s and re-checked eligibility).
  const {withKit} = kitStance({kitAnswers, hasKit});
  const kitRead = kitAnswers, kitStopped = [];   // the kit as it was written, for the record of how each answer came about (answer-chain.js)
  await chrome.scripting.executeScript({target: {tabId: tab.id, allFrames: true}, world: 'MAIN', func: values => { window.__jobadabraOldValues = values; }, args: [oldValues(kitAnswers)]}).catch(() => {});   // A230: taken off the page, asked again
  kitAnswers = withoutOurMarks(kitAnswers, (question, why) => kitStopped.push({question, reason: why.replace(' ', '_')}) && decide('fill', 'kit answer held back', {question, why, tab: tab.id}).catch(() => {}));   // A229, A230
  // Everything about this fill, for debugging and improving the extension (saved with the run in Notion).
  const debug = {version: chrome.runtime.getManifest().version, browser: navigator.userAgent, steps: [], errors: []};
  let stepAt = Date.now();
  const step = name => { const now = Date.now(); debug.steps.push({step: name, ms: now - stepAt}); stepAt = now; };
  onStep('Reading the form…');
  const run = {tab, config, useAI, force, kitAnswers, hasKit, onStep, reuse, coverLetter, early, startedAt, askedAnyway, job, event, withKit, debug, step,
    inPage, readForm, openQuestions, askAnswers, askDrafts: body => apiFor(tab.id, config, '/extension/answer', {method: 'POST', body: JSON.stringify(body)}), decide, cacheKey, usesApp, withLetterFile, judged, kitRead, kitStopped};
  const gate = await prepareFillPage(run);
  if (gate) return gate;
  run.answers = kitAnswers.map(a => ({field: a.field, value: a.answer, question: a.question, source: 'kit',
    confidence: a.needs_review ? 'low' : 'high', category: a.category || '', ...(a.declares ? {declares: a.declares === 'none' ? 'settled' : a.declares} : {})}));   // settled: what is typed from the kit is no declaration and no knockout (tab-pages.js fillableKit), so a kept form does not ask it again
  Object.assign(run, {ai: null, aiError: null, later: [], pendingAI: null, kitSkips: false});   // pendingAI: Claude's answers on their way while the known fields fill (below)
  run.me = await resolveFillContact(run);
  const answerStop = await resolveFillAnswers(run);
  if (answerStop) return answerStop;
  onStep('Filling the form…');
  await recordFillForm(run);
  if (!useAI) { Object.assign(run, kitForForm(run, run.debug.form)); run.answers.push(...run.offers); const {answers: plain, kitDrafts} = withoutKitDrafts(run.answers, run.debug.form); run.answers = [...plain, ...offeredKit(kitDrafts)]; }   // no AI to judge an older kit's choices: offered, not typed
  run.useRemembered = rememberedFillChoices(run);
  const first = await fillKnownFields(run);
  if (!first.summary) return first;
  run.summary = first.summary;
  run.notClicked = noteFirstFill(run);
  await chooseFillMenus(run);
  const laterStop = await fillLaterAnswers(run);
  if (laterStop) return laterStop;
  run.snapshots = await snapshotFill(run);
  await retryFill(run);
  await settleFill(run);
  await reportFill(run);
  await permitHooks.again(tab).catch(() => {});   // a place this fill chose itself answers the permit question it held
  const {summary, ai, aiError, kitSkips} = run;
  if (run.aiErrorDisplay) summary.aiErrorDisplay = run.aiErrorDisplay;
  return {...summary, usd: ai?.usd, aiError, coverLetter: ai?.cover_letter, ...verdictFields({ai, askedAnyway, kit: withKit || kitSkips, checkOff: config.checkEligibility === false})};
}
