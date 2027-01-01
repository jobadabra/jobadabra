// The form page and the session page, in step. The Chrome extension shows a ring on the application form (how much
// is left before you can submit) and reports it here; the session page shows the same, ticks off the agreements you
// tick in the form, and its "Open the form to tick it" makes the page scroll to that field.
//   page -> app  POST /extension/review {url, title, left, total, missing: [label], filled: [label], watch: [{id, filled: true|false|null}]}
//   app -> page  the reply: {matched, watch: [{id, label}], commands: [{focus: label}]}
// Invariants (flow core: read before editing; changing one is the owner's call, said in the commit; each names the test that guards it):
//  1. A form page is matched to its session by the job, the company, or neither (never a guess) (desktop/test/unit/main/review.test.js).
//  2. The last form states come back after a restart only for sessions that still exist (desktop/test/unit/main/review.test.js).
//  3. A job address alone never moves a session to a tab of another browser run that still reports; the tab's own session mark still does (desktop/test/unit/main/session-tab.test.js). The same holds for every other job-address match (focus report, account handlers, stuck report): they ask this file's heldElsewhere (desktop/test/guards/rules/tab-match-class.test.js).
import {UNKNOWN} from './after-send.js';
import {listenServed} from './served-told.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {pressedUnsure, sendTitleKey} from '../renderer/ready-groups.js';
import {FULL_MAX, fullField, isShared, wholeOf} from '../renderer/full-question.js';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {markedSession} from './session-tab.js';
import {isFormOf} from './form-address.js';
import {LABELS} from './contact.js';
import {controlReason} from '../shared/ladder/control-ending.js';
import {writePrivate} from './private-file.js';
const CONTACT_KEYS = Object.keys(LABELS);

const COMMAND_SECONDS = 120;   // a "show me this field" waits this long for the page to pick it up
const watches = new Map();     // session id -> [{id, label}] the app wants tracked in the form
const commands = new Map();    // session id -> queued panel commands
const fills = new Map();       // request id -> its session, recipient and resolver, held in memory only
const last = new Map();        // session id -> the last state passed on
const waiting = new Map();     // session id -> resolvers waiting for a page to take a "show me this field"
const focusAnswers = new Map(); // session id -> whether the page found the field the app asked to show
const focusWaiters = new Map(); // session id -> resolvers waiting for that answer
let reporter = () => {};
let keptFile = '';             // the last states, on disk: a restarted app shows "Ready to submit" before the page reports again

// Load the saved states (only for sessions that still exist), then save every change.
export function persist(file, sessionIds = null) {
  keptFile = file;
  try {
    for (const state of JSON.parse(fs.readFileSync(file, 'utf8'))) {
      if (!state?.id || (sessionIds && !sessionIds.includes(state.id))) continue;
      last.set(state.id, state);
      // Its tab, as the last report saw it: a restarted app knows it at once, and the next tab report says open or closed (owner, 8 Oct 2026:
      // after a restart the open Coop form showed "Form closed", the app had only the address to go by).
      if (Number.isInteger(state.tab)) { bound.set(state.id, state.tab); runOf.set(state.id, String(state.boot || '')); }
    }
  } catch {}
}
function save() {
  if (!keptFile) return;
  try { writePrivate(keptFile, JSON.stringify([...last.values()])); } catch {}
}
export const setReporter = fn => { reporter = fn; };
const stateListeners = [];   // more readers of each new form state (lib/menu-rearm.js), beside the window's reporter
export const onState = fn => { stateListeners.push(fn); };

// The session a form page belongs to, and how that was decided: 'session' (the tab carries its session id: in its own address, #jobpilotto-fill=<id>, or
// stored on it by the extension), else 'job' (the page says which posting its tab was opened for: an exact match of that address). Nothing else: no score,
// no company or title, no "the one free session" (owner, 12 Oct 2026; spec 2026-10-12-tab-owned.md). A page that carries a session that is gone
// (cancelled, started again under a new id) is 'gone': its job may find the new one, never a guess.
export function sessionFor(sessions, page, tab, boot = '') { return pick(sessions, page, tab, boot).session; }
// `boot`: the browser run the tab reports from; '' when the caller has none (then every session may match by its job).
function pick(sessions, page, tab, boot = '') {
  const named = [page.session, markedSession(page.url)].filter(Boolean);
  for (const id of named) { const own = sessions.find(session => session.id === id); if (own) return {session: own, by: 'session'}; }
  // Why (4/4, #43 of beta 41162490590, 31 Oct 2026): a job address alone never matches a session whose tab is in another browser that still reports (Gitar on #2747: after a Chrome restart the old run is dead and a job match rebinds). A hidden-browser read of a job the person has open in Chrome carries a
  // read id that is no session, so the job matched it to the person's session: its commands went to the read and the read was filled as that application. Its own mark still binds (above).
  // Needs the tab's `boot` (every current extension sends it) and the other browser's tab report (every 30 s); a session saved without a run is never excluded.
  const byJob = page.job ? sessions.filter(session => isFormOf(page.job, session.url) && !heldElsewhere(session.id, boot)) : [];   // the posting, its form address (Ashby /application, Lever /apply) or a page below it
  if (byJob.length) return {session: byJob.reduce((a, b) => (b.startedAt > a.startedAt ? b : a)), by: 'job'};
  return {session: null, by: named.length ? 'gone' : 'none'};
}

export function setWatch(id, items) {
  watches.set(id, (Array.isArray(items) ? items : []).filter(item => item?.id && item?.label).map(({id: key, label}) => ({id: String(key), label: String(label)})));
}
// "Close this form": the page answering it closes its own tab (the application was cancelled).
export function queueClose(id, now = Date.now()) {
  commands.set(id, [...(commands.get(id) || []).filter(c => now - c.at < COMMAND_SECONDS * 1000), {close: true, at: now}]);
}
// "Reload the page you are on": the panel does it itself (the repair for a panel that died with an older
// extension instance), so it works in whatever browser that panel is running in.
export function queueReload(id, now = Date.now()) {
  commands.set(id, [...(commands.get(id) || []).filter(c => now - c.at < COMMAND_SECONDS * 1000), {reload: true, at: now}]);
}
// A "show me this field" nobody picked up: dropped, so the page doesn't act on it minutes later and pull Chrome forward.
export function cancelFocus(id) {
  const rest = (commands.get(id) || []).filter(command => command.focus === undefined);
  if (rest.length) commands.set(id, rest); else commands.delete(id);
}
/** The whole wording the form reported for this question (renderer/full-question.js), else the label given: what goes back to the page. '' when two questions have shared it: write nothing. */
export const fullLabel = (id, label) => (isShared(last.get(id)?.full, String(label)) ? '' : String(wholeOf(last.get(id)?.full, String(label))).slice(0, FULL_MAX));
// "Use" on the session page: the form's own panel fills that field through the extension's fill (extension/page/propose.js).
export function queueFill(id, label, value, now = Date.now()) {
  if (!fullLabel(id, label)) return false;   // two questions have shared these words
  commands.set(id, [...(commands.get(id) || []).filter(c => now - c.at < COMMAND_SECONDS * 1000), {fill: {label: fullLabel(id, label), value: String(value).slice(0, 200)}, at: now}]);
  return true;
}
/**
 * Queue a person-triggered edit and resolve only when its recipient reports readback.
 * Returns 'filled' only on verified readback. 'unavailable' means the form never received it.
 * A rejection, a timeout after delivery or a cancelled command is 'failed'.
 */
export function waitForFill(id, label, value, ms = 20000) {
  const whole = fullLabel(id, label);
  if (!whole) return Promise.resolve('refused');
  const request = randomUUID(), at = Date.now();
  return new Promise(resolve => {
    const finish = outcome => {
      clearTimeout(timer);
      fills.delete(request);
      const rest = (commands.get(id) || []).filter(command => command.fill?.request !== request);
      if (rest.length) commands.set(id, rest); else commands.delete(id);
      resolve(outcome);
    };
    const ask = {id, finish, expiresAt: at + ms};
    const timer = setTimeout(() => finish(ask.recipient ? 'failed' : 'unavailable'), ms);
    fills.set(request, ask);
    commands.set(id, [...(commands.get(id) || []), {fill: {label: whole, value, request, expiresAt: at + ms}, at}]);
  });
}

export function queueFocus(id, label, now = Date.now()) {
  focusAnswers.delete(id);
  commands.set(id, [...(commands.get(id) || []).filter(c => now - c.at < COMMAND_SECONDS * 1000), {focus: fullLabel(id, label) || String(label), at: now}]);
}
// Tabs the extension should join (inject the panel, do not reload) because a session is waiting to show a field
// and no page has answered yet. The match is the same one a reporting page uses, so it never joins a stranger's tab.
export function tabsToArm(sessions, tabs, now = Date.now()) {
  const pending = (sessions || []).filter(session => (commands.get(session.id) || []).some(command => now - command.at < COMMAND_SECONDS * 1000));
  const urls = [];
  for (const tab of tabs || []) {
    if (!tab?.url || !sessionFor(pending, {url: tab.url, title: tab.title || ''}, NaN)) continue;
    urls.push(String(tab.url).split('#')[0]);
  }
  return [...new Set(urls)];
}
// The page scrolled, or looked and found no such field. Resolves whoever is waiting; kept if they ask just after.
export function noteFocus(sessions, payload) {
  const session = sessionFor(sessions, {url: String(payload?.url || ''), title: String(payload?.title || ''), job: String(payload?.job || ''), session: String(payload?.session || '')}, Number(payload?.tab), String(payload?.boot || ''));
  if (!session) return {ok: false};
  const found = !!payload?.found;
  focusAnswers.set(session.id, found);
  for (const done of focusWaiters.get(session.id) || []) done(found);
  focusWaiters.delete(session.id);
  return {ok: true, id: session.id};
}
// Whether the page found the field. null when it never said (the panel came forward, the field check did not).
export function focusFound(id, ms = 3000) {
  if (focusAnswers.has(id)) return Promise.resolve(focusAnswers.get(id));
  return new Promise(resolve => {
    const timer = setTimeout(() => { focusWaiters.set(id, (focusWaiters.get(id) || []).filter(fn => fn !== done)); resolve(null); }, ms);
    const done = found => { clearTimeout(timer); resolve(found); };
    focusWaiters.set(id, [...(focusWaiters.get(id) || []), done]);
  });
}
// Resolves true once a form page took this session's "show me this field", false after ms (no page with the
// extension answered: the extension isn't on that tab, or the tab is closed).
export function delivered(id, ms = 7000) {
  return new Promise(resolve => {
    const timer = setTimeout(() => { waiting.set(id, (waiting.get(id) || []).filter(fn => fn !== done)); resolve(false); }, ms);
    const done = () => { clearTimeout(timer); resolve(true); };
    waiting.set(id, [...(waiting.get(id) || []), done]);
  });
}

// Which Chrome tab is each session's form: the newest tab that reports for it (tab ids only grow within a browser run),
// so an older tab left from an earlier session of the same job neither answers for it nor hides that its form was closed.
// A tab id means something only in its browser run (Chrome numbers tabs again when it starts), so each binding keeps its run's id
// (the extension's `boot`, which changes only when Chrome starts: extension/tab-memory.js). A binding from an earlier run is a closed tab.
const bound = new Map();  // session id → tab id
const runOf = new Map();  // session id → the browser run its tab id belongs to ('' unknown: saved by an older app)
const pageAt = new Map();  // session id → when its form page last reported (the panel's poll, every few seconds): proof its tab is open
const boundAt = new Map();  // session id → when it was bound to its tab (a tab report older than that never saw the tab)
const PAGE_MS = 10 * 1000;
// Each browser's open tabs (`browser`: one Chrome profile, kept across its restarts; an older extension: its run `boot`), from its own
// reports: two browsers with the extension (a second profile, a test Chrome paired by mistake) each say what THEY have open, and one never
// closes the other's forms. A browser that restarts replaces its entry (a new run: the old tab ids mean nothing); one silent for RUN_MS is gone.
// 8 Oct 2026: a test browser with no tabs reported every few seconds, and the owner's open Coop form flipped to "Form closed".
export const RUN_MS = 90 * 1000;
const runs = new Map();   // browser (else boot) → {boot, ids: Set | null, at}
let bootId = '', clock = () => Date.now();
const liveRuns = () => { const now = clock(); for (const [key, run] of runs) if (now - run.at > RUN_MS) runs.delete(key); return [...runs.values()]; };
const sameRun = (id, boot = bootId) => !runOf.get(id) || !boot || runOf.get(id) === boot;
// The session's tab is in another browser that still reports (a restarted or silent browser holds nothing: its tab ids are closed tabs).
/** The ONE check every job-address match asks (pick here, journey-identity's resolveSession, session-flow's stuck report): is this session's tab in another browser run that still reports? (#43, #2747, #2753) */
export const heldElsewhere = (id, boot) => !sameRun(id, boot) && liveRuns().some(run => run.boot === runOf.get(id));
/** Whether another browser than `browser` (its id in the tab report) that still reports holds this session's tab: a Cancel in one Chrome profile never ends the other's form (lib/stop-all.js stopFrom). */
export const inOtherBrowser = (id, browser) => { liveRuns(); return !!runOf.get(id) && [...runs].some(([key, run]) => key !== String(browser) && run.boot === runOf.get(id)); };
function bind(id, tab, boot, by, host = '', keep = true) {
  if (bound.get(id) === tab && runOf.get(id) === boot) return;
  bindLog({id, tab, before: bound.get(id) ?? null, by, host, ...(runOf.has(id) && runOf.get(id) !== boot ? {newRun: true} : {})});
  bound.set(id, tab); runOf.set(id, boot); boundAt.set(id, clock());
  if (by.startsWith('tab report')) byReport.add(id); else byReport.delete(id);
  const state = keep && last.get(id);   // a page's report saves its own state; a tab report keeps the new tab here
  if (state && (state.tab !== tab || state.boot !== boot)) { last.set(id, {...state, tab, boot, tabAt: state.tab === tab ? state.tabAt : Date.now()}); save(); }
}
// The extension's tab report (every 30 s): which tabs exist in which run, and the session each tab carries (`sessions`: tab id → session id).
// A tab carrying a session is that session's tab, unless the session already follows a newer one.
// A binding a tab report made is only as good as the report: when a later one shows that tab open but carrying another session or none,
// the session goes back to the newest open tab that still carries it. 9 Oct 2026: the app reopened a jobs.ch form while Coop's tab was in
// front, the new tab inherited Coop's session from its opener for 10 ms (until the extension saw the fill mark), a report in between moved
// Coop onto the jobs.ch tab, and Coop's form then looked closed when that tab closed.
const byReport = new Set();   // sessions whose tab was last decided by a tab report
export function noteTabs({ids, boot, browser, sessions} = {}, known = null) {
  const run = String(boot || '');
  if (run) bootId = run;
  const openIds = Array.isArray(ids) ? new Set(ids.map(Number).filter(Number.isInteger)) : null;
  runs.set(String(browser || run), {boot: run, ids: openIds, at: clock()});
  const carried = sessions && typeof sessions === 'object' ? sessions : null;
  for (const id of carried && openIds ? [...byReport] : []) {
    const tab = bound.get(id);
    if (!sameRun(id, run) || !openIds.has(tab) || String(carried[tab] || '') === id) continue;
    const still = Object.entries(carried).filter(([other, owner]) => String(owner) === id && openIds.has(Number(other))).map(([other]) => Number(other));
    if (still.length) bind(id, Math.max(...still), run, 'tab report: its tab carries another session now');
  }
  for (const [tab, id] of Object.entries(carried || {})) {
    const tabId = Number(tab);
    if (!Number.isInteger(tabId) || !id || (known && !known.has(String(id))) || !openIds?.has(tabId)) continue;
    if (bound.has(String(id)) && sameRun(String(id), run) && bound.get(String(id)) > tabId) continue;   // it follows a newer tab
    bind(String(id), tabId, run, 'tab report');
  }
}
// true / false: the session's tab is open / was closed. null: not known (no tab id seen yet, or no report).
// Asked of the run the session's tab belongs to; a session from before runs were known asks every live run. No live run: not known.
export const tabOpen = id => {
  const live = liveRuns();
  if (!bound.has(id) || !live.length) return null;
  const tab = bound.get(id), own = runOf.get(id);
  const asked = own ? live.filter(run => run.boot === own) : live;
  if (asked.some(run => !run.ids)) return null;   // a report without tab ids says nothing
  if (asked.some(run => run.ids.has(tab))) return true;
  // Why (27 Oct 2026): every tab report is older than this tab, so none saw it: "closed" showed for up to 30 s while the new form filled. Its page's own report, a moment ago, says open.
  if (asked.length && asked.every(run => run.at < (boundAt.get(id) || 0))) return clock() - (pageAt.get(id) ?? -Infinity) < PAGE_MS ? true : null;
  return false;   // a tab report since the tab was bound lacks it (closed), or no report of its run is left (Chrome restarted, or went quiet)
};
// Open, closed or not known, per session: its own tab decides when the app knows it; otherwise the address only ever says open
// (a form on another site than the posting matches no address, and was shown closed while it was open: owner, 8 Oct 2026).
export function formStates(ids, byLook = new Set()) {
  const open = [], unsure = [];
  for (const id of ids) {
    const own = tabOpen(id);
    if (own === true || (own === null && byLook.has(id))) open.push(id);
    else if (own === null) unsure.push(id);
  }
  return {ids: open, unsure};
}
// The page's report. Returns what the page needs back: the session it matched, what to track, what to show.
// Is `tab` older than the tab the session follows now? Its reports (progress, "no form") describe a page the session left.
// The tab a session is bound to in this browser run, '' when none or bound in another run (the picker, lib/session-tab.js, takes it).
export const tabOf = (id, boot = bootId) => (bound.has(id) && sameRun(id, boot) ? bound.get(id) : '');
// The session that follows this tab in this browser run, '' when none (the person's start on a tab: lib/stop-all.js startForm).
export const sessionOfTab = (tab, boot = bootId) => [...bound].find(([id, held]) => held === tab && sameRun(id, boot))?.[0] || '';
export const olderTab = (id, tab, boot = bootId) => Number.isInteger(Number(tab)) && bound.has(id) && (!boot || !runOf.get(id) || runOf.get(id) === String(boot)) && Number(tab) < bound.get(id);
let bindLog = () => {};
// Told each time a session takes a tab as its own: which, the one before, and how it was decided (see pick).
export function onBind(fn) { bindLog = fn; }
const hostOf = url => { try { return new URL(url).hostname; } catch { return ''; } };
// A report that shows the application form (fields, not a sign-in page) while the tab the session follows shows none: the reporting tab is further along.
const countOf = count => (Number.isInteger(count?.total) && Number.isInteger(count?.left) && count.total > 0 && count.left >= 0 && count.left <= count.total ? {total: count.total, left: count.left} : null);
const showsForm = payload => Number(payload?.total) > 0 && !(payload.role ? payload.role === 'account' : payload.account);
const furtherThanBound = (id, payload) => {
  const own = last.get(id);
  return showsForm(payload) && (!own || own.account || !(own.total > 0));
};
// ...and the reverse: a newer tab that shows no application form does not take the session from the tab that holds one.
const behindBound = (id, tab, boot, payload) => {
  const own = last.get(id), held = tabOf(id, boot);
  return held !== '' && held !== tab && !!own && own.tab === held && !own.account && own.total > 0 && !showsForm(payload);
};
// The steps a card shows as one line, with no counts (extension/page-mark.js): being read, a posting, Apply pressed, a sign-in or sign-up form, its button pressed.
export const LINE_PAGES = ['reading', 'posting', 'opening', 'other', 'account', 'sign-up', 'signing-in', 'signing-up'];
const EMPTY = {letterFailed: false, letterAsked: false, letterGiven: false, total: 0, left: 0, ready: false, needs: '', manual: [], missing: [], pending: [], reasons: [], optional: [], knockouts: [], proposals: [], personalChoices: [], choices: [], asks: [], filled: []};
/**
 * The questions our server left open on a form it filled (lib/ready-handoff.js openOf), as this session's form state until a page of it reports here: the row, the card and the answer path read them like any
 * closed form's (renderer/asked-items.js). `left`: the server's own count, which may be more than it named (the rest is on the page). A text or a choice with its options is answered in the drawer; a tick, a file
 * and a choice whose list was never read wait for the page. Nothing is written while a page of this session has reported its own state. -> true when written.
 */
export function noteServed(id, open, {left = 0, filled = 0} = {}, now = Date.now()) {
  if (!id || !Array.isArray(open) || !open.length || last.get(id)?.total > 0) return false;
  const type = {text: 'text', choice: 'select', tick: 'checkbox', file: 'file'};
  // One with no place on the page (`field`) has nowhere to keep an answer given here: it waits for the page, like a choice whose list was never read.
  const here = each => !!each.field && !(each.kind === 'choice' && !each.options.length);
  const payload = {pending: open.map(each => each.label), asks: open.map(each => ({label: each.label, required: true, type: here(each) || each.kind === 'file' || each.kind === 'tick' ? type[each.kind] : '', options: here(each) ? each.options : []})),
    manual: open.filter(each => each.kind === 'tick').map(each => each.label)};
  const labels = payload.pending.map(label => String(label).slice(0, 120)), count = Math.max(left, open.length);
  const state = {id, ...EMPTY, served: true, total: filled + count, left: count, missing: labels, pending: labels, manual: payload.manual.map(label => String(label).slice(0, 120)), asks: cleanAsks(payload.asks), ...fullField(payload)};
  last.set(id, state); save(); reporter({...state, at: now});
  return true;
}
listenServed(noteServed);
// The extension's word for a session's page, as it happens (the worker sends it, so a page with no panel moves the card too). 'form': the line goes, the panel's report brings the counts.
export function notePage(id, page, now = Date.now()) {
  if (!id || ![...LINE_PAGES, 'form'].includes(page)) return false;
  const before = last.get(id) || {id};
  const {page: _old, ...rest} = before;
  const state = page === 'form' ? rest : {...before, ...EMPTY, page};
  if (JSON.stringify(before) === JSON.stringify(state)) return false;
  last.set(id, state); save(); reporter({...state, at: now});
  return true;
}
// A receipt and the command only meet on the session and the recipient frame recorded at delivery.
function takeCommands(id, payload, tab, boot, now) {
  const recipient = JSON.stringify([tab, boot, payload.frame ?? 0]);
  for (const result of Array.isArray(payload.fillResults) ? payload.fillResults.slice(0, 30) : []) {
    const ask = fills.get(result?.request);
    if (ask?.id === id && ask.recipient === recipient) ask.finish(now < ask.expiresAt && result.ok === true ? 'filled' : 'failed');
  }
  const due = (commands.get(id) || []).filter(c => now - c.at < COMMAND_SECONDS * 1000 && (!c.fill?.request || now < c.fill.expiresAt));
  commands.delete(id);
  for (const {fill} of due) {
    const ask = fills.get(fill?.request);
    if (ask) ask.recipient = recipient;
  }
  if (due.length) { for (const done of waiting.get(id) || []) done(); waiting.delete(id); }
  return due;
}
// An empty choice field's own options, cleaned: a detail proposed for it must be one of them (renderer/proposal-pick.js; owner's 0.9.71 retest A07).
const cleanChoices = choices => (Array.isArray(choices) ? choices : []).slice(0, 30).map(item => ({label: String(item?.label || '').slice(0, 120),
  options: (Array.isArray(item?.options) ? item.options : []).slice(0, 300).map(option => String(option).trim().slice(0, 80)).filter(Boolean)}))
  .filter(item => item.label && item.options.length > 1);
// Each question still open, as the form draws it (extension/page/open-asks.js): its type, whole choices, and an agreement's whole wording with its links. A list or a text past a cap is dropped whole,
// never cut: a choice or an agreement is shown as the page has it, or not at all. `label` is cut like `pending`, so the two match.
const str = (value, max) => String(value || '').slice(0, max);
const cleanAsks = asks => (Array.isArray(asks) ? asks : []).slice(0, 40).map(item => {
  const options = (Array.isArray(item?.options) ? item.options : []).map(option => String(option).trim()).filter(Boolean), text = String(item?.text || '');
  const links = (Array.isArray(item?.links) ? item.links : []).slice(0, 20).map(link => ({text: str(link?.text, 300), url: str(link?.url, 2000)})).filter(link => /^https?:\/\//.test(link.url));
  return {key: str(item?.key, 40), label: str(item?.label, 120), section: str(item?.section, 200), required: item?.required === true, type: str(item?.type, 20),
    options: options.length <= 300 && options.every(option => option.length <= 500) ? options : [], multiple: item?.multiple === true, ...(item?.search === true ? {search: true} : {}), ...(item?.pickable === true ? {pickable: true} : {}), ...(item?.chooseable === true ? {chooseable: true} : {}), ...(options.includes(item?.agrees) ? {agrees: item.agrees} : {}), agreement: item?.agreement === true,
    ...(item?.agreement === true ? {text: text.length <= 8000 ? text : '', links} : {})};
}).filter(item => item.label);
export function report(sessions, payload, now = Date.now()) {
  const page = {url: String(payload?.url || ''), title: String(payload?.title || ''), job: String(payload?.job || ''), session: String(payload?.session || '')};
  const tab = Number(payload?.tab), boot = String(payload?.boot || bootId || '');   // the run that tab id belongs to
  const {session, by} = pick(sessions, page, tab, boot);
  if (!session) return {matched: null, session: null, watch: [], commands: []};
  if (Number.isInteger(tab)) {
    // A session follows its newest tab (tab ids only grow within a browser run): an older tab of it goes quiet and is told so.
    // Unless this older tab holds the live application form and the newer one does not (the app opened a second tab, 15 Oct 2026): the page that is further wins.
    if ((olderTab(session.id, tab, boot) && !furtherThanBound(session.id, payload)) || behindBound(session.id, tab, boot, payload)) return {matched: null, moved: true, session: null, watch: [], commands: []};
    bind(session.id, tab, boot, by, hostOf(page.url), false);
    pageAt.set(session.id, clock());
  }
  // The session's tab, and when it first reported (Chrome gives no tab's creation time; its first report comes as its page
  // loads): a different tab starts the clock again, a restarted app does not (owner, 8 Oct 2026: show each session's tab).
  reportAt.set(session.id, now);   // every report, a changed state or not (lib/fill-notice.js: is the last state from after the fill?)
  noteBusy(session.id, payload);   // a fill runs on the page (pausedTabs)
  const before = last.get(session.id);
  const tabId = Number.isInteger(tab) ? tab : before?.tab ?? null;
  const tabAt = before?.tabAt && before.tab === tabId ? before.tabAt : now;
  const states = {};
  for (const item of Array.isArray(payload.watch) ? payload.watch : []) if (typeof item?.filled === 'boolean') states[String(item.id)] = item.filled;
  const state = {letterFailed: payload.letterFailed === true, letterAsked: payload.letterAsked === true, letterGiven: payload.letterGiven === true, id: session.id, url: page.url.split(/[?#]/)[0].slice(0, 300), tab: tabId, boot: Number.isInteger(tab) ? boot : before?.boot || '', tabAt, left: Math.max(0, Number(payload.left) || 0), total: Math.max(0, Number(payload.total) || 0), needs: String(payload.needs || '').replace(/\s+/g, ' ').trim().slice(0, 80), states,
    missing: (Array.isArray(payload.missing) ? payload.missing : []).slice(0, 30).map(label => String(label).slice(0, 120)).filter(Boolean),
    letterMissing: payload.letterMissing === true,   // the form waits on a letter the app has not got ready (A135): the toast counts it like the drawer
    check: payload.check === true};   // the site's own check is open on the form (A166): counted in `left`, never a question
  // A98 (owner, 22 Dec 2026, "Required + CV upload (Recommended)"): the panel's one count (extension/required-count.js), which the steps and the drawer say; two whole numbers or none.
  state.count = countOf(payload.count);
  // Pending tracks the ring, including fields filled and then emptied. Optional items stay outside that count.
  // The AI's knockouts and personal choices drive the session card's emphasis and manual action.
  for (const key of ['pending', 'optional', 'knockouts', 'personalChoices', 'manual']) {
    if (Array.isArray(payload[key])) state[key] = payload[key].slice(0, 30).map(label => String(label).slice(0, 120)).filter(Boolean);
  }
  // Text we drafted that the person has not read yet (extension/panel-written.js): counted as left, said as drafted, never as a failure (owner, 16 Oct 2026).
  if (Array.isArray(payload.drafts)) state.drafts = payload.drafts.slice(0, 30).map(item => ({label: String(item?.label || '').slice(0, 120), outline: item?.outline === true, ...(typeof item?.text === 'string' && item.text.length <= 4000 && !(item.outline === true && /^\s*•\s*Add:/m.test(item.text)) ? {text: item.text} : {})})).filter(item => item.label);
  // Why each left control is left, as a reason class and an ending (shared/ladder/control-ending.js): fixed words only, whatever the panel sent.
  if (Array.isArray(payload.why)) state.reasons = payload.why.slice(0, 30).map(item => ({label: String(item?.label || '').slice(0, 120), ...controlReason({cause: String(item?.cause || '').slice(0, 30), differs: item?.differs === true, gaveUp: item?.tries ? 'tries' : '', unread: item?.unread === true}), ...(item?.waits ? {waitsFor: String(item.waits).slice(0, 120)} : {})})).filter(item => item.label);
  // What the fill proposed for a field it left (a value), or the contact detail it asks for (a key): the session page's rows offer it.
  if (Array.isArray(payload.proposals)) state.proposals = payload.proposals.slice(0, 30).map(item => ({label: String(item?.label || '').slice(0, 120),
    value: String(item?.value || '').slice(0, 200), key: CONTACT_KEYS.includes(item?.key) ? item.key : '', guess: item?.guess === true,   // the AI's likely answer, not a stated fact
    options: (Array.isArray(item?.options) ? item.options : []).slice(0, 300).map(option => String(option).slice(0, 80)).filter(Boolean)}))
    .filter(item => item.label && (item.value || item.key));
  Object.assign(state, fullField(payload, last.get(state.id)?.full));
  state.choices = cleanChoices(payload.choices);
  state.asks = cleanAsks(payload.asks);
  // A sign-in or sign-up page (the extension's page rule, or the panel saw a password box): its fields are the account's, never the
  // application's progress: no "ready to submit", no Form completion, no empty-field rows (the session page reads `account`).
  if (payload.role ? payload.role === 'account' : payload.account) state.account = true;   // the rule's word wins: a combined page (CV + password) is the form
  state.ready = !state.account && state.total > 0 && state.left === 0 && !state.needs && !state.manual?.length;   // the AI's "needs you" (extension/form-ready.js) vetoes it: the card then says what is needed
  // Each field ticked off with the time it was first seen filled: the Applying page's "In the form" list.
  // Fields already filled when the app first hears of the form have no time (it didn't see them being filled); a field
  // filled after a fill is over was filled by you. A restarted app keeps what it had (persist).
  const seen = new Map((before?.filled || []).map(item => [item.label, item]));
  if (Array.isArray(payload.filled)) state.filled = payload.filled.slice(0, 40).map(label => String(label).slice(0, 120)).filter(Boolean)
    .map(label => seen.get(label) || {label, at: before?.filled ? now : null, by: before?.filled && payload.over && !payload.busy && !(Array.isArray(payload.ours) && payload.ours.includes(label)) ? 'you' : 'fill'});
  // A page the AI judged to have no form (posting; its Apply was pressed): no counts, no ready, no attention items: the card says what is happening (owner, 15 Oct 2026).
  if (LINE_PAGES.includes(payload.page)) Object.assign(state, {...EMPTY, page: payload.page});
  if (JSON.stringify(last.get(session.id)) !== JSON.stringify(state)) { last.set(session.id, state); save(); reporter({...state, at: now}); for (const fn of stateListeners) { try { fn(state); } catch {} } }
  const due = takeCommands(session.id, payload, tab, boot, now);
  // The panel's header: which job this is and what Claude is doing on it (no answers, no personal data).
  const about = {id: session.id, url: session.url, title: session.title || '', company: session.company || '', status: session.status, ...unknownMark(session),
    note: session.note || '', live: session.live ?? !session.endedAt, kind: session.kind || 'claude', stuck: session.stuck || ''};   // kind + stuck: the panel's Take over shows only when stuck (claude-help.js)
  return {matched: session.id, session: about, watch: watches.get(session.id) || [],
    commands: due.map(({focus, close, reload, fill}) => (close ? {close: true} : reload ? {reload: true} : fill ? {fill} : {focus}))};
}
// Send was pressed and what came of it is not known (a quit, no reply, an unclear page, or the page moved on): the panel offers no Fill, which could send the application twice.
// A form the site kept open or refused has a known result (lib/after-send.js).
function unknownMark({outcome, background}) {
  const pressed = !!background?.unsurePress || background?.reason === UNKNOWN;
  const unknown = outcome !== 'submitted' && pressed && background.state !== 'receipt_confirmed' && !['form', 'unsent', 'refused', 'spam', 'check_failed'].includes(background.afterPress);
  return {...(unknown ? {resultUnknown: true} : {}), ...sendTitle({outcome, background})};
}
// Why (A154, 22 Dec 2026, coordinator 27: the panel says what the drawer says): a filled form after a Send with no confirmation read "Ready to submit" on the page. The panel gets the drawer's own headline,
// in the app's language (renderer/ready-groups.js sendTitleKey).
function sendTitle({outcome, background}) {
  if (outcome === 'submitted' || background?.state === 'receipt_confirmed') return {};
  // A179: while a Send runs the page read "Ready to submit" and offered Fill; a second Send or a refill has no place there.
  if (background?.send || background?.state === 'submitting') return {sendTitle: t('pagesApplying.sendingTitle'), sending: true};
  if (!pressedUnsure(background)) return {};
  return {sendTitle: t(sendTitleKey(background))};
}
// The form's tab is gone and the page can't report (the extension can't reach the app): its cached "18 of 18, ready"
// describes a form that no longer exists. Forget it, here and on disk.
export function forget(id) { for (const ask of fills.values()) if (ask.id === id) ask.finish('failed'); last.delete(id); bound.delete(id); runOf.delete(id); busy.delete(id); save(); }
// Every form's last state, for a window that just loaded (⌘R) and missed them: they're passed on only when they change.
export const allStates = () => [...last.values()];
const reportAt = new Map();   // session id -> when its panel last reported (ms)
/** When the session's panel last reported, changed or not (ms; 0 when never since the app started). */
export const reportedAt = id => reportAt.get(id) || 0;
const busy = new Set();   // sessions whose page last said a fill runs on it (the panel's `busy`)
const noteBusy = (id, payload) => (payload?.busy === true ? busy.add(id) : busy.delete(id));
/** How long a page with a fill or a Use running may say nothing before the row says Chrome paused its tab (it reports every 2 s). */
export const PAUSED_AFTER_MS = 20000;
/**
 * The sessions of `ids` whose tab Chrome paused: a fill runs on the page (its last report said so) or a Use waits for it, its tab is open, and its page has said nothing for
 * PAUSED_AFTER_MS. Why (19 Dec 2026, owner's retest via 27): Chrome froze the 9fin form's background tab for 3 min 11 s; its fill and a Use waited, and nothing said why.
 */
export function pausedTabs(ids, now = Date.now()) {
  const waiting = new Set([...fills.values()].map(ask => ask.id));
  return ids.filter(id => (busy.has(id) || waiting.has(id)) && reportAt.has(id) && now - reportAt.get(id) >= PAUSED_AFTER_MS && tabOpen(id) === true);
}
/** The ids of `sessions` Chrome paused: only the person's own Chrome (the hidden browser runs with background throttling off), and never a run that ended (`stuck`): nothing runs on its page, so a quiet
 * tab there is no pause. Why (21 Dec 2026, seen live, via coordinator 27): a run that ended "could not tell how to apply" said "Chrome paused its tab" on its row for as long as the tab stayed open. */
export const pausedSessions = (sessions, now = Date.now()) => pausedTabs(sessions.filter(session => !session.background && !session.stuck).map(session => session.id), now);
export const _clock = fn => { clock = fn; };   // tests
export const _reset = () => { for (const ask of fills.values()) ask.finish('failed'); keptFile = ''; busy.clear(); watches.clear(); commands.clear(); bound.clear(); pageAt.clear(); boundAt.clear(); byReport.clear(); runOf.clear(); runs.clear(); bootId = ''; clock = () => Date.now(); last.clear(); reportAt.clear(); waiting.clear(); focusAnswers.clear(); focusWaiters.clear(); reporter = () => {}; bindLog = () => {}; };  // tests
