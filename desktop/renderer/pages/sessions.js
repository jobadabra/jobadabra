// Application sessions: the dock, the list, the next step.
import {endSending, markSending} from '../ready-sending.js';
import '../../i18n/screens-pages.js';
import {batchView, singleStartView} from '../batch-card.js';
import {t} from '../../i18n/index.js';
import {badgeLabel} from '../badge-label.js';
import {el, pill} from '../components.js';
import {icon} from '../icons.js';
import {avatar} from '../jobs-view.js';
import {chromePaused, dockEmptyView, dockOrder, firstLine, isLive, isSubmitted, sessionDuration, tickSessionClocks, sessionLabel, sessionReview, sessionUrgency, sessionsFoot} from '../session-state.js';
import {companyOf} from '../job-row-model.js';
import {shared} from './shared.js';
import {hasSessionCache, rememberSessions, rememberedSessions} from '../sessions-cache.js';
import {$, show} from './core.js';
import {pageKey} from './jobs.js';
import {attachTerminal, fitTerminal, openSession, renderSessionPage} from './session-log.js';
import {formGone, formReady, formShown, tabStatus} from './session-needs.js';
import {stageCounts} from '../pipeline-stage.js';
import {pressedUnsure} from '../ready-groups.js';
import {cancelSession, fillAgainSession, removeSession, restartSession, resumeSession, skipSession} from './session-actions.js';
export {renderNextStep} from './session-next-step.js';   // the next-step card, moved out as a pure move (13 Oct 2026)
export {cancelSession, fillAgainSession, removeSession, restartSession, resumeSession, skipSession};

// Other pages import these from here.
// The state other pages show uses the form page's state too: ready to submit once the form says so.
const closedForm = item => formGone(item);  // its Chrome tab was closed (a form or a Claude session's)
// What the session's Chrome tab says, Form closed included; the order it is read in is session-state.js sessionLabel's (an ending outranks it).
const tabSays = item => tabStatus(item) || (closedForm(item) ? [t('pagesFinalLabels.formClosed'), 'neutral'] : null);
const sessionStatus = item => sessionLabel(item, {linkOff: !!shared.formsOpen?.linkOff, tab: tabSays(item), formReady: formReady(item)});
export {firstLine, isLive, sessionDuration, sessionReview, sessionStatus as sessionState};
export {formGone, formReady, formShown};
export const pausedTab = item => chromePaused(item, shared.formsOpen);   // the Jobs row reads Chrome's paused tab as the Applying row does (session-log.js pausedNow)   // the Jobs row reads its session's stage with them (job-row-session.js): through here, no new import of session-needs.js (arch check)
export const SESSION_PILL = {running: {label: t('pagesFinalLabels.applying'), tone: 'info'}, input: {label: t('pagesSessionStates.needsInput'), tone: 'warn'}, done: {label: t('pagesSessionStates.formFilled'), tone: 'good'}};
export let sessionList = [], logChoice = {};
// Set once the app has answered with its sessions: until then "no open session" can't be told from "not loaded yet".
export let sessionsLoaded = false;
// True while the page shows the remembered list: the heading says "Updating…" until the app's own list is in.
export let sessionsFromCache = false;

// ---------- Application sessions: Apply with Claude inside the app (lib/terminals.js) ----------
// A dock of cards above the activity bar (one per session) and a session page with the live terminal (xterm.js),
// Claude's question when it waits for you, quick answers and a message box. Sessions report their state through
// Claude Code hooks; the app notifies you when one needs you.
export function sessionFor(url) {
  const key = pageKey(url || '');
  return sessionList.filter(item => pageKey(item.url) === key).pop() || null;
}
export const sessionJob = item => shared.allJobs.find(job => pageKey(job.url) === pageKey(item.url)) || {};
/** Read the session or job title, with a localized fallback when neither is recorded. */
export const sessionTitle = item => item.title || sessionJob(item).title || t('pagesProfile.application');
export const sessionCompany = item => item.company || sessionJob(item).company || new URL(item.url || 'https://job').hostname.replace(/^www\./, '');
/** The company's name to show, as Jobs writes it; sessionCompany is the stored one, which finds the form's tab. */
export const sessionEmployer = item => companyOf(sessionJob(item)) || sessionCompany(item);
// A submitted application is finished work: it lives on Jobs, not on this screen. A Read with Claude session is not an application at all
// (owner, 7 Oct 2026: "this is only for applying to jobs"): its result is in Recent activity. This list feeds the page, the badge, the dock and
// "N sessions need you", so leaving it out here leaves it out of all of them.
const stillOpen = items => (items || []).filter(item => !isSubmitted(item) && item.kind !== 'read');
/** An application that read "Cancelling…" and is gone was cancelled: its job says so at once, one or all of them. Why (A66, seen live 21 Dec 2026): until the job list was read again its row came back under Needs you as a job only checked.
 * An application open again ends that (lib/scheduled-apply.js appliedAgain): when it ends, the job stands where its check puts it. */
function markCancelled(before, now) {
  const left = new Set(now.map(item => item.id));
  for (const item of before) if (item.cancelling && !left.has(item.id)) Object.assign(sessionJob(item), {cancelled: true});
  for (const item of now) if (!item.cancelling && !item.outcome) { const job = sessionJob(item); if (job.cancelled) job.cancelled = false; }
}
export let sentSessions = [];   // left out of the list once sent; the drawer that was open on one says so instead of closing (A94)
const sendingInMain = new Set();   // the Sends main reports (background.send), so the rows say Sending… for them too
function followSends(list) {
  for (const item of list) {
    if (item.background?.send) { sendingInMain.add(item.id); markSending(item.id, item.background.send.at); } else if (item.background?.state !== 'submitting' && (sendingInMain.delete(item.id) || pressedUnsure(item.background))) endSending(item.id);   // clicked: Sending… stays until the site's answer
  }
}
export async function refreshSessions() {
  const fresh = await window.pilot.sessions().catch(() => null);
  if (fresh) { markCancelled(sessionList, fresh); sessionList = stillOpen(fresh); sentSessions = fresh.filter(isSubmitted); followSends(sessionList); rememberSessions(sessionList); }  // a failed read keeps what we have, it doesn't blank it
  sessionsLoaded = true;
  sessionsFromCache = false;
  // Paint before listeners run: one of them throwing used to skip the paint and leave the spinner up.
  const page = document.querySelector('.view[data-view="sessions"]');
  if (page && !page.hidden) renderSessionPage();
  document.dispatchEvent(new Event('sessions-loaded'));
  renderDock();
}
// The last known sessions paint at once on the next load (the app's own list replaces them in refreshSessions).
// Here rather than in a page module: an imported binding is read-only, so only this module can set it.
if (!sessionList.length) {
  const kept = rememberedSessions();
  // An empty remembered list is an answer too (the last sessions were submitted): the page shows that, not the spinner.
  if (kept.length || hasSessionCache()) { sessionList = stillOpen(kept); sessionsFromCache = true; }
}

export function sessionLogo(item) {
  const {initials, hue} = avatar(sessionEmployer(item));
  const badge = el('span', 'logo', initials);
  badge.style.setProperty('--hue', hue);
  return badge;
}
// The sessions most worth opening first: waiting for your answer, a review whose form isn't complete yet, working,
// ready to submit, then the rest (latest first).
const urgency = item => sessionUrgency(item, formReady(item));
export function bestSession() {
  return [...sessionList].sort((a, b) => urgency(a) - urgency(b) || Date.parse(b.startedAt || 0) - Date.parse(a.startedAt || 0))[0] || null;
}
/** Whether a form is being filled right now (the hints wait: pages/feature-hints.js). */
export const fillingNow = () => sessionList.some(item => !item.endedAt && urgency(item) === 2);
/** Whether applications are running: one is being filled, or the next of a batch waits its turn (the pop-up about a new version waits: pages/update.js). */
export const applyingNow = () => fillingNow() || sessionList.some(item => !item.endedAt && item.background?.state === 'queued');
/**
 * The one count of every place that says how many need the person (the sidebar badge, its foot, the Needs you tab, the dock): Applying's own stages, plus Ready to send's "Needs you first" jobs, which have no session.
 * Why (19 Dec 2026, coordinator 27's QA): the dock sorted sessions by a rule of its own, so a form that only waits for Submit read "need input" there and "Ready to send" in Applying.
 */
function needCounts() {
  const counts = stageCounts(sessionList, closedForm, formReady, item => chromePaused(item, shared.formsOpen), formShown);
  return {...counts, needs: counts.needs + (shared.readyNeeds || 0)};
}
// The menu's foot: "1 session needs you" (amber), "2 sessions open" (blue), "1 session filled" (green), else how many there are.
function renderNavBadge() {
  const open = sessionList.filter(item => !item.endedAt || sessionReview(item, formReady(item)));
  const working = open.filter(item => urgency(item) === 2).length;
  const ready = open.filter(item => urgency(item) === 3).length;
  // The menu's number is what needs the person (owner via 27, 17 Dec 2026: "The 'Needs you' count shows in the sidebar badge, not the total"), amber; with none, it is hidden.
  const count = needCounts().needs, countTone = 'warn';
  const shown = badgeLabel(count);
  // The foot says the badge's number (owner via 27, 17 Dec 2026: "one number everywhere ('6 need you')"); with nothing waiting, what runs, is filled, or how many there are.
  const {text, tone} = count ? {text: t('pagesPipeline.footNeeds', {count, shown}), tone: 'warn'} : sessionsFoot(0, working, ready, sessionList.length);
  const applyingLabel = count ? `${t('screenCommon.applying')} ${shown}` : t('screenCommon.applying');
  Object.assign($('nav-applying-badge'), {hidden: !count, textContent: shown, className: `nav-badge tone-${countTone}`, title: text});
  const applying = $('nav-applying');
  applying.setAttribute('aria-label', applyingLabel);
  applying.title = applyingLabel;
  $('nav-sessions').hidden = !sessionList.length;
  $('nav-sessions').className = `nav-sessions tone-${tone}`;
  $('nav-sessions-text').textContent = text;
  if (shared.needsYou !== count) { shared.needsYou = count; document.dispatchEvent(new Event('needs-you-changed')); }   // Focus's own line says the same number (pages/focus-waiting.js)
  $('nav-sessions').title = text;   // one row, cut with an ellipsis when narrow; the full text is here
}
export function renderDock() {
  renderNavBadge();
  const batch = batchView(shared.applyBatch);   // the Apply batch while it prepares: its own card first (renderer/batch-card.js)
  paintApplyProgress(batch);
  const live = sessionList.filter(item => !item.endedAt || item.status === 'done');
  // Not on the sessions page itself (it lists them all): the tray would only repeat what's on screen.
  const onSessionsPage = !document.querySelector('.view[data-view="sessions"]')?.hidden;
  show($('sessions-dock'), !onSessionsPage);   // always present, so a new person knows it exists (an empty state until the first session)
  const empty = dockEmptyView(sessionList, shared.dockOpen);
  if (empty && !batch) {
    $('sd-summary').replaceChildren(pill(empty.pill, 'neutral'));
    $('sd-toggle').setAttribute('aria-expanded', shared.dockOpen);
    $('sessions-dock').classList.toggle('is-closed', empty.closed);
    $('sd-cards').replaceChildren(el('p', 'muted sd-empty', empty.text));
    return;
  }
  const {filling: running, needs, ready} = needCounts();
  const preparing = batch ? [pill(batch.dock, batch.pill.tone)] : [];
  // Applying's own stages and numbers: active (blue, queued ones too), need you (amber, the sidebar's number), ready to send (green). Each session is in one of them (#3377, owner 7 Nov 2026: pills that add up).
  $('sd-summary').replaceChildren(...preparing, pill(t('pagesShortSettings.m325', {"running": running}), 'info'), ...(needs ? [pill(t('pagesPipeline.footNeeds', {count: needs, shown: badgeLabel(needs)}), 'warn')] : []),
    ...(ready ? [pill(t('pagesPipeline.dockReady', {count: ready}), 'good')] : []));
  $('sd-toggle').setAttribute('aria-expanded', shared.dockOpen);
  $('sessions-dock').classList.toggle('is-closed', !shared.dockOpen);
  const shown = [...(live.length ? live : sessionList)].sort((a, b) => dockOrder(a, closedForm) - dockOrder(b, closedForm)).slice(0, 3);
  $('sd-cards').replaceChildren(...(batch ? [batchCard(batch)] : []), ...shown.slice(0, batch ? 1 : 3).map(item => {
    const [label, tone] = sessionStatus(item);
    const card = el('div', `sd-card tone-${tone}`);
    const words = el('div', 'sd-words');
    const title = el('b', 'focus-headline', `${sessionEmployer(item)} · ${sessionTitle(item)}`);
    title.title = title.textContent;
    const state = el('div', 'sd-state');  // the badge, then what it's doing (or asking), on one line under the title
    const note = el('span', 'muted small sd-note', isSubmitted(item) ? t('pagesSessionStates.markedApplied') : item.status === 'input' ? item.brief || item.note || '' : item.note || '');
    note.title = note.textContent;
    state.append(pill(label, tone, {dot: item.status === 'running'}), note);
    words.append(title, state);
    const action = el('button', item.status === 'input' ? 'secondary is-signal' : 'secondary', item.status === 'input' ? t('pagesSessionStates.respond') : item.status === 'done' ? t('pagesCommon.review') : t('pagesSessionStates.openSession'));
    action.addEventListener('click', () => openSession(item.id));
    card.addEventListener('click', event => { if (!event.target.closest('button')) openSession(item.id); });  // the whole card
    card.append(sessionLogo(item), words, action);  // stop / open posting: on the session page (⋯), keeping cards compact
    return card;
  }));
}
function paintApplyProgress(batch) {
  const progress = $('ap-progress');
  if (progress) {
    const cards = [...(batch && ['stop', 'check'].includes(batch.action) ? [batch] : []), ...[...shared.applyStarts.values()].map(start => singleStartView(start))];
    show(progress, !!cards.length);
    progress.replaceChildren(...cards.map(batchCard));
  }
}
// The batch's card: its words, a thin bar when the count is known, and Stop (or AI settings when the AI stopped it).
function batchCard(view) {
  const card = el('div', `sd-card sd-batch tone-${view.pill.tone}`), words = el('div', 'sd-words'), state = el('div', 'sd-state');
  const title = el('b', 'focus-headline', view.title), note = el('span', 'small sd-note', view.note);
  note.title = note.textContent;
  state.append(pill(view.pill.label, view.pill.tone, {dot: view.pill.dot}), note);
  words.append(title, state);
  if (view.timing) words.append(el('span', 'muted small', view.timing));
  if (view.more) words.append(el('span', 'muted small sd-more', view.more));   // why fewer go on than were asked, on its own line
  if (view.share !== null) { const bar = el('div', 'sd-bar'); bar.style.setProperty('--share', `${Math.round(view.share * 100)}%`); words.append(bar); }
  const logo = el('span', 'sd-batch-logo');
  logo.append(icon('send'));
  card.append(logo, words);
  const run = {ai: () => window.dispatchEvent(new Event('apply-batch-ai')), stop: () => window.pilot.applyBatchStop?.(), check: () => window.dispatchEvent(new Event('apply-batch-open')), again: () => { window.pilot.applyBatchForget?.(); window.dispatchEvent(new Event('apply-batch-again')); }};   // Start again: the Apply dialog, with its own choices and confirmations
  if (view.action) {   // check: the Apply dialog opens on the held batch's check (pages/jobs-apply.js)
    const action = el('button', ['check', 'again'].includes(view.action) ? 'primary' : 'secondary', t(`pagesApplyBatch.${{ai: 'aiSettings', stop: 'stop', check: 'open', again: 'again'}[view.action]}`));
    action.dataset.action = `batch-${view.action}`;
    action.addEventListener('click', () => run[view.action]());
    card.append(action);
  }
  return card;
}
// Live while Claude works: a ticking duration, and its latest step from the log (the last "●" line it wrote).
export const sessionTail = {};  // the end of each session's output, for its latest step
export function ticking(node, prefix, since) {
  Object.assign(node.dataset, {since, prefix});
  node.textContent = prefix + sessionDuration({startedAt: since});
  return node;
}
// Open or closed as you last left it for this session; until then open while Claude works.
export function openLog(open, remember = true) {
  if (remember && shared.openSessionId) logChoice[shared.openSessionId] = open;
  show($('ss-log-body'), open);
  show($('ss-log-last'), !open);
  $('ss-expand').textContent = open ? t('pagesSessionStates.collapseLog') : t('pagesSessionStates.expandLog');
  $('ss-expand').setAttribute('aria-expanded', open);
  if (open) setTimeout(async () => {
    if (shared.termShownFor !== shared.openSessionId) await attachTerminal(shared.openSessionId);
    else fitTerminal();
    if (remember) shared.xterm?.focus();
  }, 30);
}

// Run at start-up, in the order the window has always done it (app.js calls each page's init in turn).
export async function init() {
  setInterval(() => {
    if (document.querySelector('.view[data-view="sessions"]')?.hidden) return;
    tickSessionClocks(document);
  }, 1000);
}
