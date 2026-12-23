// Session page: opening a session and its log.
import {date as displayDate} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {ai} from '../ai-name.js';
import {el, moreButton, pill} from '../components.js';
import {icon} from '../icons.js';
import {resumeOffered} from '../claude-help.js';
import {latestStep, readSessionMessage} from '../session-message.js';
import {passWheel, wheelLines} from '../wheel.js';
import {shared} from './shared.js';
import {clockTime} from './activity.js';
import {$, show} from './core.js';
import {renderJobs} from './jobs.js';
import {openView, remembered} from './nav.js';
import {cancelAllButton, chromePaused, isSubmitted, rowTell, runSince, stopShown, tabAddress} from '../session-state.js';
import {sessionModeChip} from '../background-status.js';
import {checkingTab, tabLost, formGone, formReady, formShown, reviewStates, silentChrome, waitingChrome} from './session-needs.js';
import {nudgeMissingDetails} from './contact-proposals.js';
import {sessionPanels} from '../sessions-cache.js';
import {plainFold} from './live-parts.js';
import {isLive, logChoice, openLog, refreshSessions, renderDock, renderNextStep, resumeSession, sessionCompany, sessionDuration, sessionJob, sessionList, sessionLogo, sessionReview, sessionState, sessionTail, sessionTitle, sentSessions, sessionsFromCache, sessionsLoaded, ticking} from './sessions.js';
import {richText} from './rich-text.js';
import {formLogText, renderFormLog, renderSteps, terminalShown, toggleTechnicalLog} from './session-steps.js';
import {toastMessage} from './startup.js';
import {storeName} from '../store-words.js';
import {NO_PLACE} from '../targets.js';
import {offerBrowser, startBrowserProgress} from './browser-progress.js';
import {needsBrowser} from '../apply-settings-model.js';
import {closeDrawer, drawerOpen, openDrawer, paintApplying, rowsOf as stageRows, unsureOf} from './applying-page.js';
import {nextLine, pipelineStage} from '../pipeline-stage.js';
import {sameJob} from '../same-job.js';
import {stepAt} from './session-step.js';
import {paintNeeds, rowMore} from './needs-list.js';
import {applicationMenu, listMenu} from './session-menu.js';
import {paintIconActions} from './icon-actions.js';
import {askDrafts} from './drafts-seen.js';
import {askHeldPages, pageClosed} from './held-pages.js';
import {rowStatus} from '../drawer-status.js';
import {sendingSince} from '../ready-sending.js';
import {statusMark} from '../status-mark.js';

/** The pipeline stage of a session (pipeline-stage.js), with this page's knowledge of its Chrome tab; Applying's rows and counts use it. */
// The words before a session's tab address. In Jobadabra's browser it is never a "Chrome tab": held says so, a closed form is just the address (A78; the card says which, session-live.js holdTold).
const heldTabWords = item => (!item.background ? t('pagesAuditThird.a182') : shared.held?.id === item.id && shared.held.live ? t('pagesAuditThird.heldTab') : '');
const pausedNow = item => chromePaused(item, shared.formsOpen);
const stageOf = item => pipelineStage(item, formGone, formReady(item), pausedNow(item), formShown(item));   // the drawer's own form report (A03)
const rowsOf = (list, stage) => stageRows(list, stage, stageOf);

export async function openSession(id) {
  if (!id) return;
  if (id !== shared.openSessionId) shared.termShownFor = null;  // the log shows this session's output once it's open
  shared.openSessionId = id;
  shared.openWanted = {id, at: Date.now()};   // asked for now: a render with a list from before it existed must not swap it for another
  const opened = sessionList.find(each => each.id === id);
  document.dispatchEvent(new CustomEvent('session-opened', {detail: {stage: opened ? stageOf(opened) : null}}));   // Applying shows the stage it is in (pages/ready-tab.js)
  openView('sessions');  // the list we already have, before the log is read (that read is what made the page feel stuck)
  openDrawer();   // the session's detail is Applying's drawer (owner, 17 Dec 2026, mockup state 3)
  if (!sessionTail[id]) {
    const output = await window.pilot.sessionOutput(id).catch(() => '');
    if (shared.openSessionId === id) sessionTail[id] = String(output || '').slice(-6000);
  }
  await refreshSessions();
}
// The header has nothing to say about a session that isn't there (or isn't known yet).
/** The title row's hover text: the whole "company · role" a long title cuts (A162). A page without the drawer's header (a test's small page) has no row. */
function hoverTitle(text) {
  const row = $('ss-title-row');
  if (row) row.title = text;
}
function clearHeader() {
  $('ss-title').textContent = t('pagesSessionStates.sessions');
  $('ss-role').textContent = '';
  hoverTitle('');
  $('ss-status').replaceChildren();
  $('ss-more').replaceChildren();
  $('ss-actions').replaceChildren();
  $('ss-next-title').textContent = '';
  $('ss-next-state').textContent = '';
  $('ss-stage').replaceChildren();
}
// The header says what the list says: the one label (session-state.js sessionLabel through sessions.js), so the two can no longer drift.
const stateOf = item => sessionState(item);
// The header's way out of every unfinished application at once (session-state.js cancellable). While it works the button says how many are closing (owner, 7 Nov 2026: a greyed button and the old list showed nothing).
// The button itself stays hidden (owner, 9 Dec 2026: it affects every session, so it sits in the list's own ⋯); that ⋯ and ⌘K press it.
function paintCancelAll(button, list) {
  const {closing, hidden, ...paint} = cancelAllButton(list);
  Object.assign(button, paint, {hidden: true});
  button.dataset.offered = hidden ? '' : '1';
  if (closing) button.disabled = true;   // only ever switched on here: pages/session-cancel-all.js owns switching it back on when its call returns
}
// A session's mode at a glance (background-status.js sessionModeChip): the list row and the header show the same chip.
const modeChip = item => { const chip = sessionModeChip(item); if (!chip) return ''; const {glyph, text, tone, title} = chip, node = pill(text, tone, {title}); node.classList.add('mode-pill'); node.prepend(icon(glyph)); return node; };

// The status line takes the state's tone (the dot before it); the box under it shows only when the state has something to say there (a stop, a closed tab,
// Claude's own words, the hidden browser's live page): the open form's and a filled form's say nothing the status line and the list don't.
function syncStatus() {
  const tone = /tone-(\w+)/.exec($('ss-decision').className)?.[1] || 'neutral';
  $('ss-status-line').className = `ss-subtitle ss-status-line tone-${tone}`;
  show($('ss-decision'), [...$('ss-question').childNodes].some(node => node.nodeType !== 3 ? node.textContent.trim() || node.children?.length || node.classList?.contains('skeleton') : node.textContent.trim()));
}
const seenStage = new Map();   // session id -> the stage it was last drawn in, while its drawer was open
// Why (A126, 22 Dec 2026, owner: "If we opened a session in the drawer, we should follow that session", "Focus the new tab"): when the open session moves to another stage the list shows that tab; the drawer stays. A tab the person presses is theirs: nothing changes while the stage does not.
function followStage(item) {
  if (!item || !drawerOpen()) { seenStage.clear(); return; }
  const stage = stageOf(item), before = seenStage.get(item.id);
  seenStage.clear();   // only the session shown: another one opened later starts from its own first look
  seenStage.set(item.id, stage);
  if (!before || before === stage) return;
  document.dispatchEvent(new CustomEvent('session-opened', {detail: {stage}}));
  requestAnimationFrame(() => document.querySelector('#ss-grid .ss-row.is-current')?.scrollIntoView?.({block: 'nearest'}));   // its row, highlighted, in view
}
let shown = {id: '', job: '', item: null};   // the session and job the drawer shows, so the job is found again under a new session id
const wanted = () => (shared.openWanted && Date.now() - shared.openWanted.at < 15000 ? shared.openWanted.id : null);
// The session the drawer is on: the open one, or after its job got a new id (Continue) or was sent, that same job's.
function openItem() {
  const open = sessionList.find(entry => entry.id === shared.openSessionId);
  if (open || !shown.job || !drawerOpen()) return open;
  if (wanted() && wanted() !== shown.id) return undefined;   // another session was just asked for and is not in this list yet: that request stands
  const item = sessionList.find(entry => entry.url === shown.job) || sentSessions.find(entry => entry.url === shown.job) || keptAsSent();
  if (item) { shared.openSessionId = item.id; shared.termShownFor = null; } else closeDrawer();
  return item;
}
// The application shown, once it is recorded as sent and has left the list: the drawer stays on it and says Sent.
// Why (A106, 21 Dec 2026, seen live): after a confirmed Send the drawer showed another application; the owner's rule is that it stays on the sent job and never closes by itself.
function keptAsSent() {
  const last = shown.item;
  if (!last || (last.background?.state !== 'receipt_confirmed' && !shared.saidSent?.has(last.id) && sessionJob(last).stage !== 'Applied')) return undefined;
  return {...last, outcome: 'submitted', status: 'done', live: false, endedAt: last.endedAt || new Date().toISOString()};
}
// A list row's one line with the status mark; a Send is said in the drawer's words.
function rowNext(entry, stage, label, status) {
  const line = el('span', `small ss-row-next is-${stage}`, status?.kind === 'sending' ? `${status.title} · ${status.text}` : nextLine(stage, label));
  if (status) line.prepend(statusMark(status, true));
  return line;
}
// The session the page draws: the open one, else the first. Why (A193, 22 Dec 2026, owner's live app: a notice for a sent job opened another company's application): one that was asked for and is
// not in the list never gives way to another; its drawer waits the 15 s a new session may take, then closes.
function drawnSession() {
  const asked = !!shared.openSessionId && (drawerOpen() || wanted() === shared.openSessionId);
  const item = openItem() || (asked ? undefined : sessionList[0]);
  if (!item && drawerOpen() && asked && !wanted()) closeDrawer();
  return item;
}
// View job: a sent application's job opens here, on its Application tab (owner, 23 Dec 2026); before Send, and for a job not in the list, the employer's page.
function paintViewJob(item) {
  const sent = isSubmitted(item) || item.background?.state === 'receipt_confirmed', job = sent && shared.openSentJob ? shared.allJobs.find(each => sameJob(each.url, item.url)) : null;
  $('ss-view-job').textContent = t(`pagesSessionStates.${job ? 'viewJobHere' : 'viewJob'}`);
  $('ss-view-job').onclick = event => { event.preventDefault(); if (job) shared.openSentJob(job); else window.pilot.openExternal(item.url); };
}
export function renderSessionPage() {
  // The session shown is the open one; after a reload (⌘R) the one open before it, else the first. It becomes the
  // open session, so the log, replies and buttons act on the session you see (with none set, the log stayed empty).
  shared.openSessionId = shared.openSessionId || remembered('session') || null;
  // Why (A93, 21 Dec 2026, seen live): Continue gave the job a new session id and the open drawer showed another application. The drawer follows its job; one whose job or session is gone closes, and never shows another's (A193: drawnSession above).
  const item = drawnSession();
  // A session opened a moment ago (Take over, a notification) may not be in this list yet: keep it asked for; the next list has it.
  // (9 Oct 2026: after Take over the app showed the oldest session, Manor, instead of the new one.)
  if (item && item.id !== shared.openSessionId && shared.openSessionId !== wanted()) { shared.openSessionId = item.id; shared.termShownFor = null; }
  if (item && item.id === shared.openSessionId) shown = {id: item.id, job: item.url, item};
  if (item) remembered('session', item.id);
  followStage(item);
  // Nothing read yet → the spinner. A remembered list, even an empty one, is the page (Updating… until the app
  // answers). The app's own empty list → the empty state. The shell never paints before one of those is known.
  const panels = sessionPanels({loaded: sessionsLoaded, count: sessionList.length, fromCache: sessionsFromCache});
  show($('ss-loading'), panels.loading);
  show($('ss-empty'), panels.empty);
  show($('ss-grid'), panels.grid);
  show($('ss-refreshing'), panels.refreshing);
  paintCancelAll($('ss-cancel-all'), sessionList);
  $('ss-stop').hidden = !stopShown(shared.stopPinnedUntil);   // shown for 30 s by its ⌘K entry only (nav.js)
  if (panels.loading) { clearHeader(); return; }  // nothing to describe yet
  paintApplying(sessionList, {titleOf: sessionTitle, companyOf: sessionCompany, stageOf});   // the count line, Did you submit these?, Just sent (pages/applying-page.js)
  // The Filling stage (owner, 17 Dec 2026: "which is working by itself … which needs his action"): each row has one line saying that the app works, instead of the state's pill (the stage is the tab).
  const row = entry => {
    const [label, tone] = stateOf(entry), stage = stageOf(entry), status = rowStatus(entry, sendingSince(entry.id));
    const li = el('li', `ss-row tone-${tone}${entry.id === item?.id && drawerOpen() ? ' is-current' : ''}`);
    li.dataset.stage = stage;
    const words = el('div', 'ss-row-words'), role = el('b', 'ss-row-role', sessionTitle(entry));
    role.title = sessionTitle(entry);  // one line in the list; the whole title on hover
    const tell = rowTell(entry, sessionList);   // two postings of one role at one company: the place or the posting number tells them apart
    words.append(role, el('span', 'muted small ss-row-top', [sessionCompany(entry), tell, clockTime(entry.startedAt)].filter(Boolean).join(' · ')), rowNext(entry, stage, label, status));
    const chips = el('div', 'ss-row-state');
    if (status?.kind !== 'sending') chips.append(modeChip(entry));   // "Waits for your Submit" is not true of a Send that is going
    li.append(sessionLogo(entry), words, chips, rowMore(() => applicationMenu(entry), sessionTitle(entry), entry.cancelling));
    li.addEventListener('click', () => openSession(entry.id));
    return li;
  };
  $('ss-list').replaceChildren(...rowsOf(sessionList, 'filling').reverse().map(row));
  // Needs you (owner, 20 Dec 2026): every application that waits for the person and every checked job that can't start without them, in three sections, one button each (needs-list.js).
  // The row shown in the drawer is marked while it is open.
  const needRow = entry => {
    const job = sessionJob(entry);
    return {key: entry.id, url: entry.url, step: stepAt(entry, 'needs'), fit: job.fit, title: sessionTitle(entry),
      company: job.company?.trim() || entry.company, location: job.location?.trim() || entry.location, code: job.code || entry.jobCode,
      logo: sessionLogo(entry), open: () => openSession(entry.id), press: (step, button) => shared.doStep(entry, step, button), menu: () => applicationMenu(entry), ending: !!entry.cancelling, current: entry.id === item?.id && drawerOpen()};
  };
  const redraw = () => document.dispatchEvent(new Event('applying-stage'));
  void askHeldPages(sessionList, redraw);
  void askDrafts(sessionList, pageClosed, redraw);
  paintNeeds($('ap-needs-sections'), [...unsureOf(sessionList), ...rowsOf(sessionList, 'needs')].map(needRow).concat(shared.needRows || []), (reason, place) => toastMessage(t('pagesReadyTab.actionFailed'), reason, place, 'bad'));
  if (!item) { clearHeader(); return; }
  const [label, tone] = stateOf(item);
  // "Acme Robotics · Cloud Engineering Manager", then one status line (renderNextStep writes it): the list row beside it already shows the state's pill and mode.
  $('ss-title').textContent = sessionCompany(item);
  $('ss-role').textContent = `· ${sessionTitle(item)}`;
  hoverTitle(`${sessionCompany(item)} · ${sessionTitle(item)}`);   // A162: a long title is cut with …; the whole one shows on hover
  $('ss-status').replaceChildren();
  show($('ss-log'), terminalShown(item));   // the terminal only for a Claude conversation with Claude help on, or when asked (session-steps.js)
  renderSteps(item);   // no terminal behind a form session: the form in Chrome is the whole story
  const job = sessionJob(item);
  const head = el('div', 'ss-job-card');
  const words = el('div', 'ss-job-words');
  const place = [...String(item.location || job.location || '').split(/\s*;\s*/), item.workMode || job.work_mode].filter(Boolean).join(' · ');
  // Details' first lines: where the job is, its Chrome tab, which CV goes in.
  plainFold(item);
  if (place) words.append(el('span', 'muted', place));
  // Its Chrome tab: where it is now, when it opened, for how long (owner, 8 Oct 2026). Closed: the last address it had.
  const tab = reviewStates.get(item.id), address = tabAddress(tab?.url);
  if (address) {
    const line = el('span', 'muted small ss-job-tab');
    const link = Object.assign(el('a', 'link', address), {href: '#', title: tab.url});
    link.addEventListener('click', event => { event.preventDefault(); window.pilot.openExternal(tab.url); });
    const opened = tab.tabAt ? displayDate(new Date(tab.tabAt), {hour: '2-digit', minute: '2-digit'}) : '';
    // Unknown while Chrome is checked or silent: its last address, never "open for" a tab nobody can see (owner, 8 Oct 2026).
    const unknown = checkingTab(item) || waitingChrome(item) || silentChrome(item) || tabLost(item);
    line.append(formGone(item) ? t('pagesAuditThird.a180') : unknown ? t('pagesAuditThird.a181') : heldTabWords(item), link);
    if (opened) line.append(t('pagesShortSettings.m309', {"opened": opened}));
    if (opened && !formGone(item) && !unknown) line.append(ticking(el('span'), t('pagesAuditThird.a183'), new Date(tab.tabAt).toISOString()));
    words.append(line);
  }
  const cv = shared.cvLine?.(item) || '';
  if (cv) words.append(el('span', 'muted small', cv));
  // View job sits beside the title (owner via 27, 17 Dec 2026: "company · role, with View job ↗"), not here in Details.
  paintViewJob(item);
  head.append(words);
  $('ss-job').replaceChildren(head);
  renderNextStep(item);
  paintIconActions(item);
  syncStatus();
  const review = sessionReview(item, formReady(item));
  const [logLabel, logTone] = isSubmitted(item) ? [label, tone] : item.status === 'running' ? [t('pagesCommon.working'), 'info']
    // Claude stopped on a list for you ("Needs you: tick the robot box, reply ok") in a live window: it waits, it has not completed (8 Oct 2026).
    : review && isLive(item) && readSessionMessage(item.question || '').needs.length ? [t('pagesFinalLabels.waitingYou'), 'warn']
    : review ? [t('pagesFinalLabels.completed'), 'good']
    : item.status === 'input' && !isLive(item) ? [t('pagesFinalLabels.closedWithApp'), 'neutral']
    : item.status === 'input' ? [t('pagesFinalLabels.waitingReply'), 'warn'] : [label, tone];
  const livePill = pill(`${logLabel} · ${sessionDuration(item)}`, logTone, {dot: true});
  if (item.status === 'running') ticking(livePill, `${logLabel} · `, runSince(item));
  $('ss-live-state').replaceChildren(livePill);
  $('ss-log-last').textContent = `> ${isSubmitted(item) ? t('pagesDynamicSessionReports.m344', {"storeName": storeName()}) : review ? t('pagesSessionStates.filledReview') : item.note || t('pagesCommon.starting')}`;
  // A session that isn't running (closed with the app, or ended) takes no typing: say so, with Resume one click away.
  const offline = !isLive(item);
  show($('ss-offline'), offline);
  show($('ss-replies'), !offline);
  $('ss-offline-resume').hidden = !item.resumable || isSubmitted(item) || !resumeOffered();
  $('ss-offline').querySelector('span').textContent = isSubmitted(item)
    ? t('pagesDynamicSessionReports.m345', {"storeName": storeName()})
    : item.resumable
    ? (resumeOffered() ? ai(t('pagesAuditPunct.a52')) : t('pagesSessionStates.conversationReference'))
    : t('pagesSessionStates.endedNew');
  renderFormLog(item);   // a form in Jobadabra's browser has its own steps, never Claude's terminal (A97)
  openLog(logChoice[item.id] ?? item.status === 'running', false);
}
function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
export async function attachTerminal(id) {
  const {Terminal} = await import('../../node_modules/@xterm/xterm/lib/xterm.mjs');
  const {FitAddon} = await import('../../node_modules/@xterm/addon-fit/lib/addon-fit.mjs');
  if (!shared.xterm) {
    shared.xterm = new Terminal({fontFamily: cssVar('--font-mono'), fontSize: 12, lineHeight: 1.35, cursorBlink: true, cursorStyle: 'bar', convertEol: false, scrollback: 5000,
      theme: {background: cssVar('--navy'), foreground: cssVar('--on-navy'), cursor: cssVar('--signal'), selectionBackground: cssVar('--navy-active')}});
    shared.xtermFit = new FitAddon();
    shared.xterm.loadAddon(shared.xtermFit);
    shared.xterm.open($('ss-terminal'));
    shared.xterm.onData(data => {
      if (!shared.openSessionId) return;
      const item = sessionList.find(entry => entry.id === shared.openSessionId);
      // Keys typed into a session that isn't running: point at Resume instead of losing them silently.
      if (item && !isLive(item)) { if (!/^\x1b\[[IO]$/.test(data)) $('ss-offline').classList.add('is-flash'), setTimeout(() => $('ss-offline').classList.remove('is-flash'), 900); return; }
      window.pilot.sessionWrite(shared.openSessionId, data);
    });
    // The wheel scrolls the log (see wheel.js); a live Claude on its own full screen gets it instead.
    let carry = 0;
    shared.xterm.attachCustomWheelEventHandler(event => {
      const live = sessionList.find(entry => entry.id === shared.openSessionId)?.live !== false;
      if (passWheel({live, mouse: shared.xterm.modes.mouseTrackingMode !== 'none'})) return true;
      event.preventDefault();
      const lineHeight = $('ss-terminal').querySelector('.xterm-rows')?.firstElementChild?.offsetHeight || 16;
      const step = wheelLines(event, shared.xterm.rows, lineHeight, carry);
      carry = step.carry;
      if (step.lines) shared.xterm.scrollLines(step.lines);
      return false;
    });
    new ResizeObserver(() => fitTerminal()).observe($('ss-terminal'));
  }
  // Drawn only while the log is open: a terminal laid out while hidden has no size and stays blank.
  if ($('ss-log-body').hidden) { shared.termShownFor = null; return; }
  // A finished session reads as its conversation (page text, full width); the terminal is for a running Claude
  // (Resume brings it back). Without a transcript, the recorded screen.
  const item = sessionList.find(entry => entry.id === id);
  if (item && renderFormLog(item)) { shared.termShownFor = id; return; }
  const talk = item && !isLive(item) ? await window.pilot.sessionTranscript(id).catch(() => null) : null;
  const asText = !!talk?.length;
  show($('ss-transcript'), asText);
  show($('ss-terminal'), !asText);
  if (asText) { renderTranscript(talk); shared.termShownFor = id; return; }
  // The session's screen at the size it was drawn for, then fitted to the log (a running Claude redraws for it).
  const {data, cols, rows} = await window.pilot.sessionSnapshot(id);
  shared.xterm.reset();
  shared.xterm.resize(cols, rows);
  shared.xterm.write(data, () => { fitTerminal(); shared.xterm.scrollToBottom(); shared.xterm.refresh(0, shared.xterm.rows - 1); });
  shared.termShownFor = id;
}
// One font for every session, the page's size. A running Claude redraws for the log's width; a finished session is
// a recording wrapped at the width it had, so it may leave room on the right (bigger text to fill it looked out of
// place next to the page, 29 Sep 2026).
const hhmm = iso => (iso ? displayDate(new Date(iso), {hour: '2-digit', minute: '2-digit'}) : '');
function renderTranscript(talk) {
  const box = $('ss-transcript');
  box.replaceChildren(...talk.map(entry => {
    if (entry.kind === 'steps') {
      const fold = el('details', 'ss-tr-steps');
      const count = entry.count || entry.steps.length;
      fold.append(el('summary', '', t('pagesShortSettings.m310', {"count": count, "value3": entry.steps.at(-1)})));
      const list = el('ul');
      list.append(...entry.steps.map(text => el('li', '', text)));
      fold.append(list);
      return fold;
    }
    const row = el('div', `ss-tr-msg is-${entry.kind}`);
    const head = el('div', 'ss-tr-who');
    head.append(el('b', '', entry.kind === 'you' ? t('pagesSessionStates.you') : ai('{AI}')), el('span', '', entry.time || hhmm(entry.at)));
    const body = el('div', 'ss-tr-text');
    body.append(...(entry.kind === 'claude' ? richText(entry.text) : [el('p', '', entry.text.length > 400 ? `${entry.text.slice(0, 400)}…` : entry.text)]));
    row.append(head, body);
    return row;
  }));
  box.scrollTop = box.scrollHeight;
}
export function fitTerminal() {
  if (!shared.xterm || document.querySelector('.view[data-view="sessions"]').hidden || $('ss-log-body').hidden) return;
  try { shared.xtermFit.fit(); } catch { return; }
  if (shared.openSessionId) window.pilot.sessionResize(shared.openSessionId, shared.xterm.cols, shared.xterm.rows);
}
// Typing a reply: the text, then Enter (Claude Code sends a message on Return).
export function say(text) {
  if (!shared.openSessionId || !text.trim()) return;
  window.pilot.sessionWrite(shared.openSessionId, text.trim());
  setTimeout(() => window.pilot.sessionWrite(shared.openSessionId, '\r'), 60);
  shared.xterm?.focus();
}

// Run at start-up, in the order the window has always done it (app.js calls each page's init in turn).
export async function init() {
  document.querySelectorAll('[data-say]').forEach(button => button.addEventListener('click', () => say(button.dataset.say)));
  $('ss-steps-log').addEventListener('click', () => { const item = sessionList.find(entry => entry.id === shared.openSessionId); if (item) { toggleTechnicalLog(item); renderSessionPage(); } });
  window.addEventListener('claude-help', () => { if (shared.openSessionId) renderSessionPage(); });   // Settings' Claude switch: the session's buttons follow it at once
  $('ss-list-more').replaceChildren(moreButton(listMenu, t('pagesCommon.more')));   // what acts on every application
  $('ss-offline-resume').addEventListener('click', () => { const item = sessionList.find(entry => entry.id === shared.openSessionId); if (item) resumeSession(item); });
  $('ss-copy').addEventListener('click', async () => {
    const form = sessionList.find(entry => entry.id === shared.openSessionId && entry.background);
    const text = form ? formLogText(form) : (await window.pilot.sessionOutput(shared.openSessionId)).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');
    await navigator.clipboard.writeText(text);
    toastMessage(t('pagesSessionStates.logCopied'), t('pagesSessionStates.outputClipboard'), NO_PLACE.done, 'good');
  });
  // The whole header bar opens and closes the log (Copy log does its own thing).
  $('ss-log-head').addEventListener('click', event => { if (!event.target.closest('#ss-copy')) openLog($('ss-log-body').hidden); });
  $('ss-log-last').addEventListener('click', () => openLog(true));
  window.pilot.onSession((event, payload) => {
    if (event === 'data') {
      sessionTail[payload.id] = ((sessionTail[payload.id] || '') + payload.data).slice(-6000);
      if (payload.id !== shared.openSessionId) return;
      const step = $('ss-step') && latestStep(sessionTail[payload.id]);
      if (step) $('ss-step').textContent = step;
      if ($('ss-log-body').hidden) shared.termShownFor = null;  // replayed in full when the log opens
      else if (shared.termShownFor === payload.id) shared.xterm?.write(payload.data);
      return;
    }
    if (event === 'open') { openSession(payload.id); return; }
    if (event === 'journal') { if (!document.querySelector('.view[data-view="sessions"]').hidden) refreshSessions(); return; }   // a live-log step (lib/session-journal.js): only the Sessions page shows it
    if (event === 'update' && (payload?.kind === 'form' || payload?.inChrome)) nudgeMissingDetails();   // a form is being filled: details it will ask for
    refreshSessions().then(() => { if (!document.querySelector('.view[data-view="jobs"]').hidden) renderJobs(); });
  });
  if (!sessionList.length) renderSessionPage();  // nothing remembered: the spinner, not an empty workspace
  // A stage tab pressed, or Needs you's job count changed (pages/ready-tab.js). Why the sidebar too (A66, seen live 21 Dec 2026): its number was drawn before that count, so it stayed at 30 after several cancels.
  document.addEventListener('applying-stage', () => { renderSessionPage(); renderDock(); });
  refreshSessions();
  // Background automation chosen and its browser not there yet: the Applying page offers the download (the person's press starts it).
  startBrowserProgress().then(async () => offerBrowser($('ss-browser'), needsBrowser((await window.pilot.state().catch(() => null))?.settings))).catch(() => {});
}
