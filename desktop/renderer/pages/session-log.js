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
import {cancelAllButton, chromePaused, isSubmitted, rowTell, stopShown, tabAddress} from '../session-state.js';
import {sessionModeChip} from '../background-status.js';
import {checkingTab, tabLost, formGone, formReady, formShown, reviewStates, silentChrome, waitingChrome} from './session-needs.js';
import {nudgeMissingDetails} from './contact-proposals.js';
import {sessionPanels} from '../sessions-cache.js';
import {pressedUnsure} from '../ready-groups.js';
import {cancelSession, fillAgainSession, isLive, logChoice, openLog, refreshSessions, renderNextStep, restartSession, resumeSession, sessionCompany, sessionDuration, sessionJob, sessionList, sessionLogo, sessionMenu, sessionReview, sessionState, sessionTail, sessionTitle, sessionsFromCache, sessionsLoaded, ticking} from './sessions.js';
import {richText} from './rich-text.js';
import {renderSteps, terminalShown, toggleTechnicalLog} from './session-steps.js';
import {toastMessage} from './startup.js';
import {storeName} from '../store-words.js';
import {NO_PLACE, sessionPlace} from '../targets.js';
import {offerBrowser, startBrowserProgress} from './browser-progress.js';
import {needsBrowser} from '../apply-settings-model.js';
import {drawerOpen, openDrawer, paintApplying, rowsOf as stageRows} from './applying-page.js';
import {nextLine, pipelineStage, rowAnswer} from '../pipeline-stage.js';
import {formGone as appClosedForm} from '../handed-words.js';
import {actionButton} from './action-row.js';
import {formCounts} from '../session-summary.js';

/** The pipeline stage of a session (pipeline-stage.js), with this page's knowledge of its Chrome tab; Applying's rows and counts use it. */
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
function clearHeader() {
  $('ss-title').textContent = t('pagesSessionStates.sessions');
  $('ss-role').textContent = '';
  $('ss-status').replaceChildren();
  $('ss-more').replaceChildren();
  $('ss-quick')?.replaceChildren();   // a page without the quick row (a test's stand-in) has none to clear
  $('ss-actions').replaceChildren();
  $('ss-next-title').textContent = '';
  $('ss-next-state').textContent = '';
  $('ss-stage').replaceChildren();
}
// The header says what the list says: the one label (session-state.js sessionLabel through sessions.js), so the two can no longer drift.
const stateOf = item => sessionState(item);
// The header's way out of every unfinished application at once (session-state.js cancellable). While it works the button says how many are closing (owner, 7 Nov 2026: a greyed button and the old list showed nothing).
// The button itself stays hidden (owner, 9 Dec 2026: it affects every session, so it sits in ⋯, not beside Open in Chrome); ⋯ and ⌘K press it.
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
// A pressed Submit not yet confirmed (#4688) offers neither Start again nor Cancel: starting again could apply twice.
const stillOpen = item => !isSubmitted(item) && !pressedUnsure(item.background);
// The drawer's visible row (owner, 17 Dec 2026: "the menu actions button is too hidden … We have a lot of space"): the common actions of this session,
// with their icons: Cancel application, then Check match and Tailor my CV (or Add job to my list). -> [{icon, label, run}]
function quickActions(item) {
  if (pressedUnsure(item.background)) return [];
  const quick = stillOpen(item) ? [{icon: 'undo', label: t('pagesSessionStates.cancelApplication'), run: () => cancelSession(item)}] : [];
  return [...quick, ...(shared.cvMenu?.(item, {done: () => renderSessionPage(), problem: (title, text) => toastMessage(title, text, sessionPlace(item), 'bad')}) || [])];
}
// The footer's ⋯ (owner, 9 Dec 2026; 17 Dec 2026): the rare and the risky ways out, each with its icon. View job is by the title, the common actions in the row above.
const asksHere = item => !!item.background && shared.liveAsks === item.id;   // the drawer's card asks something (session-live.js)
function detailMenu(item) {
  const open = stillOpen(item), again = open && item.kind !== 'form';
  // A background card's own actions (Open in my browser, Skip this role) come first: the one ⋯ of the drawer (pages/session-live.js renderLive, owner 17 Dec 2026).
  const menu = open && item.background && shared.liveMenu?.id === item.id ? [...shared.liveMenu.items] : [];   // never after a pressed Submit or once it is done
  if (asksHere(item)) menu.push(...quickActions(item));   // one main button in the row, the rest here (owner, 19 Dec 2026, the drawer render)
  if (again) menu.push({icon: 'refresh', label: t('pagesSessionStates.startAgain'), run: () => restartSession(item)});
  menu.push(...(shared.stepMenu || []));   // the state's quiet buttons: Pause, Skip, Watch the log, Resume, Remove (session-next-step.js)
  menu.push({icon: 'terminal', label: terminalShown(item) && !resumeOffered() ? t('pagesCommon.hideLog') : t('pagesCommon.technicalLog'), run: () => { toggleTechnicalLog(item); renderSessionPage(); }});
  menu.push(...sessionMenu(item).slice(1));   // the session's own menu (sessions.js) without its first entry, the posting: View job is by the title
  // Last (19 Dec 2026): it ends every application, so it never leads the menu of one.
  if ($('ss-cancel-all').dataset.offered) menu.push({icon: 'layers', label: $('ss-cancel-all').textContent, danger: true, run: () => $('ss-cancel-all').click()});
  return menu;
}
function drawQuick(item) {
  $('ss-quick')?.replaceChildren(...(asksHere(item) ? [] : quickActions(item)).map(action => {
    const button = el('button', 'secondary small-btn with-icon', icon(action.icon));
    button.append(el('span', '', action.label));
    button.addEventListener('click', () => action.run());
    return button;
  }));
}
export function renderSessionPage() {
  // The session shown is the open one; after a reload (⌘R) the one open before it, else the first. It becomes the
  // open session, so the log, replies and buttons act on the session you see (with none set, the log stayed empty).
  shared.openSessionId = shared.openSessionId || remembered('session') || null;
  const item = sessionList.find(entry => entry.id === shared.openSessionId) || sessionList[0];
  // A session opened a moment ago (Take over, a notification) may not be in this list yet: keep it asked for; the next list has it.
  // (9 Oct 2026: after Take over the app showed the oldest session, Manor, instead of the new one.)
  const wanted = shared.openWanted && Date.now() - shared.openWanted.at < 15000 ? shared.openWanted.id : null;
  if (item && item.id !== shared.openSessionId && shared.openSessionId !== wanted) { shared.openSessionId = item.id; shared.termShownFor = null; }
  if (item) remembered('session', item.id);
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
  // The Filling and Needs you stages (owner, 17 Dec 2026: "which is working by itself … which needs his action"): the same rows, each with one line saying who acts next
  // instead of the state's pill (the stage is the tab). A Submit pressed unconfirmed is under Did you submit these?. The row shown in the drawer is marked while it is open.
  const rowFacts = entry => ({gone: formGone(entry), paused: pausedNow(entry), ready: formReady(entry), left: formCounts(reviewStates.get(entry.id)).hasForm ? formCounts(reviewStates.get(entry.id)).left : 0, form: reviewStates.get(entry.id) || null});   // the drawer's own count of what is left
  const row = entry => {
    const [label, tone] = stateOf(entry), stage = stageOf(entry);
    const li = el('li', `ss-row tone-${tone}${entry.id === item?.id && drawerOpen() ? ' is-current' : ''}`);
    li.dataset.stage = stage;
    const words = el('div', 'ss-row-words'), role = el('b', 'ss-row-role', sessionTitle(entry));
    role.title = sessionTitle(entry);  // one line in the list; the whole title on hover
    const tell = rowTell(entry, sessionList);   // two postings of one role at one company: the place or the posting number tells them apart
    words.append(role, el('span', 'muted small ss-row-top', [sessionCompany(entry), tell, clockTime(entry.startedAt)].filter(Boolean).join(' · ')), el('span', `small ss-row-next is-${stage}`, nextLine(stage, label, entry, rowFacts(entry))));
    const chips = el('div', 'ss-row-state');
    // A form the app closed under (sa's card, owner 18 Dec 2026) has its one action on the row: Fill it again, the drawer's own primary (session-actions.js).
    const again = appClosedForm(entry.background) && actionButton(t('pagesReadyTab.fillAgain'), 'primary', async event => {   // disabled while it runs; back on after, since a cancelled press (the extension dialog closed) redraws nothing
      event.stopPropagation();
      const node = event.currentTarget;
      node.disabled = true;
      try { await fillAgainSession(entry); } finally { node.disabled = false; }
    });
    // Why (A01, the 0.9.71 retest, via coordinator 27; owner: "Build it, show me first"): a held form's one action names its question and opens the drawer on that field (session-live.js focusAsked).
    const asked = !again && stage === 'needs' && rowAnswer(entry, rowFacts(entry));
    // Owner, 19 Dec 2026 (via 27, "Quiet \"Answer\" button (Recommended)"): a small outlined Answer, the same for one or several questions; the row's line names the question, the button's accessible name carries it too.
    const answer = asked && actionButton(t('pagesPipeline.answerQuiet'), 'secondary', event => {
      event.stopPropagation();
      shared.focusAsk = {id: entry.id, question: asked.question};
      openSession(entry.id);
    });
    if (answer) { answer.title = asked.question; answer.setAttribute('aria-label', asked.label); answer.classList.add('small-btn'); }
    chips.append(modeChip(entry));
    li.append(...[sessionLogo(entry), words, again || answer, chips, icon('chevron')].filter(Boolean));
    li.addEventListener('click', () => openSession(entry.id));
    return li;
  };
  $('ss-list').replaceChildren(...rowsOf(sessionList, 'filling').reverse().map(row));
  $('ss-needs-list').replaceChildren(...rowsOf(sessionList, 'needs').reverse().map(row));
  if (!item) { clearHeader(); return; }
  const [label, tone] = stateOf(item);
  // "Acme Robotics · Cloud Engineering Manager", then one status line (renderNextStep writes it): the list row beside it already shows the state's pill and mode.
  $('ss-title').textContent = sessionCompany(item);
  $('ss-role').textContent = `· ${sessionTitle(item)}`;
  $('ss-status').replaceChildren();
  $('ss-more').replaceChildren(moreButton(() => detailMenu(item), t('pagesCommon.more')));
  drawQuick(item);
  show($('ss-log'), terminalShown(item));   // the terminal only for a Claude conversation with Claude help on, or when asked (session-steps.js)
  renderSteps(item);   // no terminal behind a form session: the form in Chrome is the whole story
  const job = sessionJob(item);
  const head = el('div', 'ss-job-card');
  const words = el('div', 'ss-job-words');
  const place = [...String(item.location || job.location || '').split(/\s*;\s*/), item.workMode || job.work_mode].filter(Boolean).join(' · ');
  // Details' first lines: where the job is, its Chrome tab, which CV goes in.
  $('ss-details-title').textContent = t('pagesSessionSimple.details');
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
    line.append(formGone(item) ? t('pagesAuditThird.a180') : unknown ? t('pagesAuditThird.a181') : t('pagesAuditThird.a182'), link);
    if (opened) line.append(t('pagesShortSettings.m309', {"opened": opened}));
    if (opened && !formGone(item) && !unknown) line.append(ticking(el('span'), t('pagesAuditThird.a183'), new Date(tab.tabAt).toISOString()));
    words.append(line);
  }
  const cv = shared.cvLine?.(item) || '';
  if (cv) words.append(el('span', 'muted small', cv));
  // View job sits beside the title (owner via 27, 17 Dec 2026: "company · role, with View job ↗"), not here in Details.
  $('ss-view-job').onclick = event => { event.preventDefault(); window.pilot.openExternal(item.url); };
  head.append(words);
  $('ss-job').replaceChildren(head);
  renderNextStep(item);
  syncStatus();
  const review = sessionReview(item, formReady(item));
  const [logLabel, logTone] = isSubmitted(item) ? [label, tone] : item.status === 'running' ? [t('pagesCommon.working'), 'info']
    // Claude stopped on a list for you ("Needs you: tick the robot box, reply ok") in a live window: it waits, it has not completed (8 Oct 2026).
    : review && isLive(item) && readSessionMessage(item.question || '').needs.length ? [t('pagesFinalLabels.waitingYou'), 'warn']
    : review ? [t('pagesFinalLabels.completed'), 'good']
    : item.status === 'input' && !isLive(item) ? [t('pagesFinalLabels.closedWithApp'), 'neutral']
    : item.status === 'input' ? [t('pagesFinalLabels.waitingReply'), 'warn'] : [label, tone];
  const livePill = pill(`${logLabel} · ${sessionDuration(item)}`, logTone, {dot: true});
  if (item.status === 'running') ticking(livePill, `${logLabel} · `, item.startedAt);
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
  $('ss-offline-resume').addEventListener('click', () => { const item = sessionList.find(entry => entry.id === shared.openSessionId); if (item) resumeSession(item); });
  $('ss-copy').addEventListener('click', async () => {
    const text = (await window.pilot.sessionOutput(shared.openSessionId)).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');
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
  document.addEventListener('applying-stage', () => renderSessionPage());   // a stage tab pressed, or Needs you's job count changed (pages/ready-tab.js)
  refreshSessions();
  // Background automation chosen and its browser not there yet: the Applying page offers the download (the person's press starts it).
  startBrowserProgress().then(async () => offerBrowser($('ss-browser'), needsBrowser((await window.pilot.state().catch(() => null))?.settings))).catch(() => {});
}
