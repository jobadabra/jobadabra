// Settings page: the overview of every service (AI, Notion, Gmail, Telegram, Always on, extras) and each one's sub-page.
import {registerPart, visitPart} from './nav-history.js';
import {date as displayDate} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {showMode} from '../assistant-mode.js';
import {showClaudeAuto} from '../claude-auto.js';
import {openLogs} from './logs.js';
import '../../i18n/native.js';
import {el, tile} from '../components.js';
import {icon} from '../icons.js';
import {betaText, testText, updateText} from '../update-text.js';
import {shared} from './shared.js';
import {settingDone, settingRefused} from '../setting-save.js';
import {$, aiReady, show} from './core.js';
import {stateLine} from '../state-line.js';
import {standingTone, versionWords} from '../extension-update-view.js';
import {SERVICE_CACHE, aiService, aiSource, extensionFrom, justStarted, lastChecks} from '../service-status.js';
import {aiProblem, keyName} from '../ai-switch-guard.js';
import {isPlanEngine} from '../ai-engines.js';
import {outOfCredit, chosen as chosenAi, ownKeys} from '../ai-engine-view.js';
import {openView} from './nav.js';
import {kept} from '../view-memory.js';
import {aiLeaveGuard} from './ai-engine.js';
import {profileBar} from './profile-save-bar.js';
import {detailsChanged} from './details-drafts.js';
import {profileTab, showContact} from './profile.js';
import {startDefault} from '../tab-choice.js';
import {byStore} from '../store-words.js';
import {openPhones, refreshPhones, seenLine} from './phone-connect.js';
import {phoneStanding, view as phoneView} from '../phone-view.js';
import {SERVICES, isListed, isRequired} from './services-list.js';
import {addReportButtons} from './connect-report.js';
import {openLinkedinConsent, refreshLinkedin, view as linkedinView} from './linkedin-consent.js';
import {openEasyApply, refreshEasyApply, view as easyApplyView} from './easy-apply-consent.js';
import {messagesActions, refreshMessages, stateWords as messagesWords, view as messagesView} from './linkedin-messages-row.js';
import {rowOf as easyApplyRow} from '../easy-apply-words.js';
import {signinLine} from '../linkedin-words.js';
import {emailSetupCard} from './setup-email-card.js';
import {plainError} from '../run-warnings.js';
import {runningNow} from '../always-on-choice-words.js';
import {beforeOpen, onSettingsPage} from './open-hooks.js';

// ---------- Settings: sub-pages (Overview, Application profile, Automation, Connections, Data & backup, Advanced) ----------
let pageNow = '';
let readingFolder = 0;
/** Show an inactive Mac folder only when main has verified its identity. */
export function showOlderFolder(info) {
  const row = $('older-folder');
  row.replaceChildren();
  row.hidden = !info;
  if (!info) return;
  const action = el('button', 'danger-outline', t('native.oldTrash'));
  const words = el('span', '', t('native.oldNotice', info));
  row.append(words, action);
  action.onclick = async () => {
    action.disabled = true;
    const result = await window.pilot.trashOlderFolder(info.id).catch(() => null);
    if (!action.isConnected) return;
    if (result?.ok) { readingFolder++; showOlderFolder(null); return; }
    if (!result?.cancelled) words.textContent = t('native.oldFailure');
    action.disabled = false;
  };
}
onSettingsPage.data = async () => {
  const request = ++readingFolder;
  const info = await window.pilot.olderFolder().catch(error => { console.error('Settings · older folder', error); return null; });
  if (request === readingFolder) showOlderFolder(info);
};
export function settingsPage(name) {
  if (pageNow === 'profile' && name !== 'profile' && !profileBar().leave(() => { pageNow = ''; settingsPage(name); })) return;   // unsaved Profile edits: ask first
  if (pageNow === 'connections' && name !== 'connections' && !aiLeaveGuard(() => { pageNow = ''; settingsPage(name); })) return;   // an AI that cannot run: ask first (owner, 8 Dec 2026)
  if (pageNow === 'credentials' && name !== 'credentials') hideCredentialSecrets();   // a revealed password does not wait behind the page you left (#3530)
  pageNow = name;
  kept('settings-page', name);
  if (name === 'connections' && lastStatus) setTimeout(() => autoConnect(lastStatus), 0);  // after the page is shown
  if (name === 'profile') openProfile();
  if (name === 'credentials') openCredentials();
  onSettingsPage[name]?.();   // a section that reads its data when shown (Employers: open-hooks.js)
  if (name === 'logs') setTimeout(() => openLogs().catch(error => console.error('Settings · logs:', error)), 0);  // after the page is shown
  document.querySelectorAll('[data-settings-page]').forEach(page => show(page, page.dataset.settingsPage === name));
  // Profile is its own page (owner, 18 Oct 2026, UI redesign fix 9): its heading and 5 tabs, without "Settings", its list of sections or a second heading.
  // Every way in (the sidebar's Profile, Settings → Profile, Overview's Edit profile, ⌘K) passes here. Guarded by test/unit/renderer/profile-page.test.js.
  document.querySelector('.view[data-view="settings"]')?.classList.toggle('is-profile', name === 'profile');
  // The menu: Profile is a Settings page of its own there.
  document.querySelectorAll('.nav[data-view="settings"]').forEach(nav => nav.classList.toggle('active', (nav.dataset.settings === 'profile') === (name === 'profile')));
  document.querySelectorAll('.settings-nav [data-settings-go]').forEach(button => button.classList.toggle('is-active', button.dataset.settingsGo === name));
}
// A Settings section the person picked while on Settings: a step Back returns from. Drawing one for a move (openView) records nothing.
export function pickSettings(name) {
  const was = pageNow;
  settingsPage(name);
  if (pageNow === name) visitPart('settings', name, was);   // held by unsaved edits: no step
}
registerPart('settings', settingsPage);
// One Settings card (setting-<id>): its sub-page, then scrolled to. Used by every link into Settings.
export function openSetting(id) {
  beforeOpen[id]?.();
  const card = $(`setting-${id}`) || $(id);  // a card, or a part of one (tg-cloud: inside Always on)
  if (!card || card.closest('[data-parked]')) return;   // a parked feature's card never opens (src/features.py PARKED)
  const view = card.closest('.view')?.dataset.view;
  if (view && view !== 'settings') {  // a card on another page (Profile: CV, details, links, assistant)
    openView(view);
    setTimeout(() => card.scrollIntoView({behavior: 'smooth', block: 'start'}), 50);
    arrived(card);   // the same glow as on Settings, so a pop-up's click shows which card it meant
    return;
  }
  // Called from another page (the sidebar's allowance counter, a dialog's button): show Settings first, else only its inner page changed
  // behind the screen that was open and the click seemed to do nothing.
  if (document.querySelector('.view[data-view="settings"]')?.hidden) openView('settings');
  settingsPage(card.closest('[data-settings-page]')?.dataset.settingsPage || 'overview');
  if (card.dataset.profilePanel) profileTab(card.dataset.profilePanel);   // a card on a Profile tab (Your details' sections): that tab, not the default
  if (card.classList.contains('conn-panel')) document.querySelectorAll('.conn-panel').forEach(panel => show(panel, panel === card));
  setTimeout(() => card.scrollIntoView({behavior: 'smooth', block: 'start'}), 50);
  arrived(card);
}
// The card a link led to glows for a moment, so it's clear which one on the page was meant.
function arrived(card) {
  card.classList.remove('is-arrived');
  void card.offsetWidth;  // restart the glow when the same card is opened twice
  card.classList.add('is-arrived');
  setTimeout(() => card.classList.remove('is-arrived'), 2400);
}
// Settings → Profile: CV, Your details and What we learned. What goes into applications; nothing here re-scores jobs.
async function openProfile() {
  const stillDefault = startDefault();   // "CV" is only the default: a tab picked while the state loads stays (tab-choice.js)
  shared.state = await window.pilot.state();
  showClaudeAuto();
  showMode(shared.state.settings);
  showContact();
  if (stillDefault()) profileTab(kept('profile-tab') || 'cv', {byDefault: true});
}

// Each service's state. Keys are known at once (this Mac); Google (a Python check) and the extension answer later, so
// their last answer is remembered here and shown meanwhile ("Checking…" the very first time).
const keyTitle = engine => keyName(engine).replace(/^./, first => first.toUpperCase());   // a key's name at the start of a line
function statusFrom({extension, google, gmail}) {
  // The chosen AI that cannot run (no key, a refused key) says why, in the guard's words: "Not working · The API key is missing" (owner, 8 Dec 2026), never "Connected".
  const engine = chosenAi(shared.state.settings, !!ownKeys(shared.state).ANTHROPIC_API_KEY, 'settings');
  // A plan (Claude Code, Codex) that cannot run says why too (state().aiPlanTrouble, lib/ai-needed.js planTrouble: Verify's answer or a task's sign-out, lib/plan-health.js).
  const plan = isPlanEngine(engine) && shared.state.aiPlanTrouble ? {reason: shared.state.aiPlanTrouble} : null;
  const phone = phoneStanding(phoneView.phones, seenLine), broken = engine && (aiProblem(engine, shared.state) || plan);   // nothing chosen yet: "Not connected", as before
  const ai = outOfCredit(shared.state, engine) ? {on: false, words: t('aiSwitch.outOfCredit')} : broken ? {on: false, words: t('aiSwitch.notWorking', {reason: broken.reason.charAt(0).toUpperCase() + broken.reason.slice(1)})}
    : aiService(aiReady(), shared.state.aiKeyBad);   // a key the provider refused (401, lib/ai-key-health.js) is never "Connected"
  const on = {ai: ai.on, notion: !!shared.state.secrets.NOTION_TOKEN, serpapi: !!shared.state.secrets.SERPAPI_API_KEY, brave: !!shared.state.secrets.BRAVE_SEARCH_API_KEY,
    cloud: !!shared.state.settings.cloud?.repo, 'tg-cloud': !!shared.state.settings.telegramCloud,
    telegram: !!(shared.state.secrets.TELEGRAM_BOT_TOKEN && shared.state.settings.telegramChatId), notify: !!shared.state.notifyBy?.includes('email'), google: !!google?.connected, gmail: !!gmail?.connected, extension: extension.on, 'linkedin-jobs': linkedinView.on, 'linkedin-easy-apply': easyApplyRow(easyApplyView).on,
    'linkedin-messages': messagesView.on && messagesView.signedIn, phone: phoneView.phones.length > 0};
  const detail = {ai: aiReady() && {cli: t('pagesFinalLabels.claudePlan'), codex: t('pagesFinalLabels.codexPlan'), antigravity: t('aiEngines.connectedPlan'), openai: t('pagesFinalLabels.openaiApiKey'), gemini: keyTitle('gemini'), openrouter: keyTitle('openrouter'), api: t('pagesFinalLabels.anthropicApiKey'), free: t('helperMore.builtInAi')}[aiSource(shared.state)], google: google?.connected && google.email, gmail: gmail?.connected && gmail.email, extension: extension.on && versionWords(extension.version, extension.standing),
    phone: phone.detail, telegram: on.telegram && shared.state.settings.telegramBot && `@${shared.state.settings.telegramBot}`, notify: on.notify && shared.state.settings.notifyEmail,
    'linkedin-messages': messagesView.signedIn && messagesView.on && messagesWords(messagesView), cloud: shared.state.settings.cloud?.repo, 'tg-cloud': shared.state.settings.telegramCloud?.url?.replace('https://', '')};
  const needs = signinLine(linkedinView);   // #3911: LinkedIn jobs is on but its sign-in needs the person: the card says so, never "Connected"
  const words = {phone: phone.words, extension: extension.on || extension.checking ? '' : extension.words, 'linkedin-jobs': needs || t('pagesCommon.off'), 'linkedin-easy-apply': easyApplyRow(easyApplyView).words, 'linkedin-messages': messagesView.on ? messagesWords(messagesView) : t('pagesCommon.off'), ai: ai.words};
  const checking = {google: !google, extension: extension.checking};
  return {on, detail, words, checking, tone: {extension: standingTone(extension), phone: phone.tone}, aiBroken: !!broken, needsYou: {'linkedin-jobs': !!needs, 'linkedin-easy-apply': easyApplyRow(easyApplyView).lost}, extensionIdle: extension.state === 'idle', missing: SERVICES.find(service => isRequired(service) && !on[service.id] && !checking[service.id]) || null};
}
// The extension's state: renderer/service-status.js extensionFrom (a kept record is judged at the time it was kept).
// The extension card's first paint reads the same kept record (pages/extension-setup.js), so there is one copy.
export const keptExtension = () => lastChecks()?.extension || null;
// From what's known: the kept answer is shown at once, then the real checks land a moment later.
const quickStatus = () => { const last = lastChecks(); return statusFrom({extension: extensionFrom(last?.extension), google: last?.google, gmail: last?.gmail}); };
/** Whether a connection's card (its id without "setting-") belongs in ⌘K: the same rule as the Connections list (services-list.js isListed); a card that is no service always does. */
export function serviceListed(id) {
  const service = SERVICES.find(one => one.id === id);
  return !service || (!!shared.state?.secrets && isListed(service, quickStatus().on));
}
async function serviceStatus() {
  const [google, seen, found, gmail, update] = await Promise.all([window.pilot.googleStatus().catch(() => ({})), window.pilot.extensionSeen().catch(() => null),
    window.pilot.extensionInstall().catch(() => null), window.pilot.gmailStatus().catch(() => ({})), window.pilot.extensionUpdate().catch(() => null)]);
  const record = {standing: update?.standing || '', installed: found?.installed || [], seen, browserUp: found?.browserUp ?? null, browser: found?.browser || '', at: Date.now()};
  const live = extensionFrom(record, {justStarted: justStarted()});   // no report yet since the start: the kept answer stays meanwhile
  const kept = live.checking ? keptExtension() : record;
  try { localStorage.setItem(SERVICE_CACHE, JSON.stringify({google: {connected: !!google.connected, email: google.email || ''}, gmail: {connected: !!gmail.connected, email: gmail.email || ''}, extension: kept})); } catch {}
  return {...statusFrom({extension: live.checking && kept ? extensionFrom(kept) : live, google, gmail}), folder: found?.folder || ''};
}
// An extension that is installed but not talking to the app needs one press (its options page pairs itself on
// opening), not the install steps: every button that would send the user to those steps connects instead.
const connectsNow = (service, status) => service.id === 'extension' && !!status.extensionIdle;
let connecting = false, autoAt = 0, autoCount = 0, lastStatus = null;
const AUTO_WAIT_MS = 5 * 60 * 1000, AUTO_MAX = 3;  // a broken connection is retried every 5 min, three times, then left to the button
export async function connectExtension({auto = false} = {}) {
  if (connecting) return;
  connecting = true;
  try {
    const result = await window.pilot.extensionOptions().catch(() => null);
    const {toastMessage} = await import('./startup.js');  // dynamic: startup.js imports this file
    if (result?.opened) toastMessage(t('pagesSetup.connectingExtension'), auto ? t('pagesSetup.extensionOpened') : t('pagesSetup.extensionOpen'), {card: 'extension'}, 'info');
    else if (!auto) { toastMessage(t('pagesSetup.extensionFailed'), t('pagesSetup.openExtension'), {card: 'extension'}, 'bad'); openSetting('extension'); }
    for (const wait of [3000, 8000]) setTimeout(() => import('./connections.js').then(page => page.showExtensionStatus()), wait);
  } finally { connecting = false; }
}
// Nobody has to press it: while the Connections page is in front and the extension is installed but silent, the connection
// is made again (not more often than every 5 min, three tries in a row), and the count starts over once it reports.
function autoConnect(status) {
  lastStatus = status;
  const page = document.querySelector('[data-settings-page="connections"]');
  const here = page && !page.hidden && !document.querySelector('.view[data-view="settings"]')?.hidden;
  if (status.on?.extension) autoCount = 0;
  if (!here || document.querySelector('.menu-tour') || !status.extensionIdle || status.checking?.extension || autoCount >= AUTO_MAX || Date.now() - autoAt < AUTO_WAIT_MS) return;
  autoAt = Date.now();
  autoCount++;
  connectExtension({auto: true});
}
function showAlert(prefix, missing, status) {
  show($(`${prefix}-alert`), !!missing);
  if (!missing) return;
  const connect = connectsNow(missing, status);
  $(`${prefix}-alert-title`).textContent = prefix === 'ov' ? t('pagesSetup.finishConnecting', {service: missing.name}) : t('pagesSetup.notConnected', {service: missing.name});
  $(`${prefix}-alert-text`).textContent = missing.why;
  $(`${prefix}-alert-go`).textContent = prefix === 'ov' || connect ? t('pagesSetup.connectService', {service: missing.name}) : t('pagesSetup.setupService', {service: missing.name});
  $(`${prefix}-alert-go`).onclick = () => (connect ? connectExtension() : openSetting(missing.id));
}
function renderConnections(status) {
  const {on, detail, words = {}, missing, checking = {}, tone = {}} = status;
  show($('connections-dot'), !!missing);
  showAlert('conn', missing, status);
  const card = service => {
    const box = el('div', 'service-card is-row');
    box.dataset.service = service.id;   // ⌘K folds its Manage under its card (nav.js)
    const text = el('span', 'service-text');
    text.append(el('b', '', service.name), el('span', 'muted small', service.what));
    const needsYou = !!status.needsYou?.[service.id];   // #3911: LinkedIn jobs is on and its sign-in needs the person: Renew, not Manage
    const button = el('button', on[service.id] && !needsYou ? 'secondary' : 'secondary is-signal', needsYou ? t('pagesLinkedinServices.renewButton') : on[service.id] ? t('pagesCommon.manage') : service.connect || t('pagesCommon.connect'));
    button.addEventListener('click', () => (service.id === 'linkedin-jobs' ? openLinkedinConsent({mode: needsYou ? 'renew' : on['linkedin-jobs'] ? 'manage' : 'turn-on'})
      : service.id === 'phone' ? openPhones() : service.id === 'linkedin-easy-apply' ? openEasyApply() : connectsNow(service, status) ? connectExtension() : openSetting(service.id)));
    const actions = el('span', 'service-actions');
    actions.append(stateLine(on[service.id] && !needsYou, detail[service.id], checking[service.id], words[service.id], tone[service.id]),
      ...(service.id === 'linkedin-messages' ? messagesActions() : [button]));  // state, then the way in (LinkedIn messages: its switch and Read now)
    box.append(tile(service.icon, tone[service.id] === 'quiet' ? 'neutral' : on[service.id] && !needsYou && tone[service.id] !== 'warn' ? 'good' : 'warn'), text, actions);
    return box;
  };
  // A service still being checked sits with the connected ones until it answers (it usually is).
  const connected = service => on[service.id] || checking[service.id];
  const listed = SERVICES.filter(service => isListed(service, on));
  $('conn-on').replaceChildren(...listed.filter(connected).map(card));
  $('conn-off').replaceChildren(...listed.filter(service => !connected(service)).map(card));
  show($('conn-off-head'), listed.some(service => !connected(service)));
  void addReportButtons(listed, on, {...status.needsYou, ai: status.aiBroken});
  autoConnect(status);
}
export async function renderOverview() {
  // Each part as soon as it's known: the cards and the settings at once, then the backup, the contact details
  // (read from Notion) and the Gmail / extension checks, each as it answers, none waiting for the others.
  showServicesNow();
  window.pilot.backupStatus().then(renderBackup, () => renderBackup({}));
  window.pilot.contact().then(renderContact, () => renderContact(null));
  renderServices(await serviceStatus());
  checkingLine(false);
}
// Under the Connections title: what's being checked right now, then when it was.
function checkingLine(busy) {
  const line = $('conn-status');
  if (busy) line.replaceChildren(el('span', 'spinner small'), t('pagesSetup.checkingConnections'));
  else line.replaceChildren(icon('check'), t('pagesSetup.checkedNow'));
  line.classList.toggle('is-done', !busy);
}
// A fresher answer from a detail card (Gmail and Calendar, Chrome extension): the Overview and Connections cards follow
// it, so the same service never shows "Not connected" at the top and "Connected" below.
export function noteCheck(part) {
  const last = lastChecks() || {};
  try { localStorage.setItem(SERVICE_CACHE, JSON.stringify({...last, ...part})); } catch {}
  refreshServices();
}
// A connection changed in the app (Always on turned on or off): the cards follow at once, from what's known.
for (const name of ['linkedin-changed', 'easy-apply-changed', 'linkedin-messages-changed', 'phones-changed', 'always-on-way']) window.addEventListener(name, () => refreshServices());
export function refreshServices() {
  if (shared.state?.secrets) renderServices(quickStatus());
}
// An AI switch (pages/ai-engine.js switched()): the AI row follows at once, "Not working · …" for an AI that cannot run (owner's manual test, 11 Dec 2026).
window.addEventListener('claude-help', () => { if (shared.state?.secrets) renderServices(quickStatus()); });
// Settings opened: the service cards from what's known now, before the page's other reads.
export function showServicesNow() {
  if (!shared.state?.secrets) return;
  refreshLinkedin().catch(() => {});   // the LinkedIn row follows the app's switch (it redraws on 'linkedin-changed')
  refreshPhones().catch(() => {});
  refreshEasyApply().catch(() => {});   // so does Easy Apply's, beside it ('easy-apply-changed')
  refreshMessages().then(() => window.dispatchEvent(new Event('linkedin-messages-changed'))).catch(() => {});   // and LinkedIn messages' (pages/linkedin-messages-row.js)
  renderServices(quickStatus());
  checkingLine(true);
  renderKnown();
}
function renderServices(status) {
  const {on, detail, words = {}, missing, checking, tone = {}} = status;
  renderConnections(status);
  renderDiagnostics(status);
  renderUpdate();
  renderBeta();
  showAlert('ov', missing, status);
  $('ov-services').replaceChildren(...SERVICES.filter(isRequired).map(service => {
    const card = Object.assign(document.createElement('button'), {type: 'button', className: 'service-card', title: t('pagesSetup.openService', {service: service.name})});
    const text = el('span', 'service-text');
    text.append(el('b', '', service.name), stateLine(on[service.id], detail[service.id], checking[service.id], words[service.id], tone[service.id]));
    card.append(tile(service.icon, tone[service.id] === 'quiet' ? 'neutral' : on[service.id] && tone[service.id] !== 'warn' ? 'good' : 'warn'), text);
    card.addEventListener('click', () => openSetting(service.id));
    return card;
  }));
  emailSetupCard($('ov-services'), openSetting).catch(error => console.error('Settings · email card:', error));
}
// Overview's summaries. What this Mac knows is shown at once; the rest fills in as it answers.
function renderKnown() {
  $('ov-cv').textContent = shared.state.settings.cvName || t('pagesCommon.noneYet');
  const chosen = kind => document.querySelector(`[data-schedule="${kind}"]`)?.selectedOptions[0]?.textContent || '';
  $('ov-search').textContent = chosen('search') || '—';
  $('ov-cloud').textContent = shared.state.settings.cloud?.repo ? t('pagesShortSettings.m336', {"repo": shared.state.settings.cloud.repo}) : t('pagesSetup.offOpen');
  if (!$('ov-contact').firstChild) $('ov-contact').replaceChildren(stateLine(false, '', true));
  if (!$('ov-backup').textContent) $('ov-backup').replaceChildren(stateLine(false, '', true));
}
function renderContact(contact) {
  if (!contact) {
    const line = el('span', 'service-state');
    line.append(icon('info'), el('span', 'service-state-text', byStore(t('pagesSetup.notionReadFailed'), t('pagesSetup.contactReadFailed'))));
    $('ov-contact').replaceChildren(line);
    return;
  }
  const needed = {first_name: t('pagesFinalLabels.firstName'), last_name: t('pagesFinalLabels.lastName'), email: t('pagesCommon.email'), phone: t('pagesStatus.phone')};
  const gaps = Object.keys(needed).filter(key => !contact[key]).map(key => needed[key]);
  const line = el('span', `service-state${gaps.length ? '' : ' is-on'}`);
  line.append(icon(gaps.length ? 'info' : 'check'), el('span', 'service-state-text', gaps.length ? t('pagesSetup.missing', {details: gaps.join(', ')}) : t('pagesCommon.complete')));
  $('ov-contact').replaceChildren(line);
}
function renderBackup(backup) {
  $('ov-backup').textContent = backup?.at ? displayDate(new Date(backup.at), {dateStyle: 'medium', timeStyle: 'short'}) : t('pagesCommon.noneYet');
}
// Automation: run mode (this Mac while open, or Always on in GitHub); both segments lead to the Always on card.
export function showRunMode() {
  const repo = shared.state.settings.cloud?.repo, on = !!runningNow(shared);
  document.querySelectorAll('[data-run-mode]').forEach(button => button.classList.toggle('is-active', (button.dataset.runMode === 'cloud') === on));
  $('run-mode-text').textContent = repo ? t('pagesDynamicSessionReports.m380', {"repo": repo})
    : on ? `${t('helperFlow.scheduleOurs')}.` : t('pagesSetup.scheduledLocal');
  $('run-mode-more').textContent = on ? t('pagesSetup.manageAlways') : t('pagesSetup.learnAlways');
  $('tz-note').textContent = t('pagesSetup.timeZone', {zone: Intl.DateTimeFormat().resolvedOptions().timeZone});
}
function renderDiagnostics({on, detail, checking, tone}) {
  const version = document.querySelector('[data-version]')?.textContent?.trim();
  $('diag-app').replaceChildren(stateLine(true, version));
  $('diag-app').firstChild.lastChild.textContent = t('pagesShortSettings.m338', {"value1": version ? ` · ${version}` : ''});
  $('diag-ext').replaceChildren(stateLine(on.extension, detail.extension, checking?.extension, '', tone?.extension));
  $('diag-search').textContent = $('last-search').textContent;
}
// Updates: this version, and whether it's the latest (the app checks at start and every 10 minutes; Check now asks GitHub).
async function renderUpdate() {
  const status = await window.pilot.updateStatus().catch(() => ({}));
  const {latest, text} = updateText(status);
  $('diag-update-text').replaceChildren(icon(latest ? 'check' : 'info'), ` ${text}`);
  $('diag-update-text').className = `service-state${latest ? ' is-on' : ''}`;
  $('diag-update-check').hidden = !!status.fromStore;   // the Store copy: the Store checks, ours never would
}

// Beta: opt-in, off by default. Joining asks in a native dialog (main.js); "Back to stable" shows while this install is ahead of the stable version.
async function renderBeta() {
  const state = await window.pilot.betaState().catch(() => ({fromSource: true}));
  const {text, toggle, back} = betaText(state);
  $('diag-beta-text').textContent = text;
  $('diag-beta-toggle').textContent = toggle;
  $('diag-beta-toggle').hidden = !toggle;
  $('diag-beta-toggle').dataset.on = state.on ? '1' : '';
  $('diag-beta-back').hidden = !back;   // also for a test-build install that is ahead of stable
  const test = testText(state);
  $('diag-test-text').textContent = test.text;
  $('diag-test-toggle').textContent = test.toggle;
  $('diag-test-toggle').hidden = !test.toggle;
  $('diag-test-toggle').dataset.on = state.test ? '1' : '';
}

// Run at start-up, in the order the window has always done it (app.js calls each page's init in turn).
export async function init() {
  $('diag-update-check').addEventListener('click', async () => {
    const button = $('diag-update-check');
    button.disabled = true;
    $('diag-update-text').replaceChildren(el('span', 'spinner'), t('pagesSetup.checkingSpace'));
    const result = await window.pilot.updateCheck().catch(error => ({ok: false, text: error.message}));
    button.disabled = false;
    if (result?.ok === false) { $('diag-update-text').textContent = result.text; return; }
    renderUpdate();
  });
  $('diag-beta-toggle').addEventListener('click', async () => {
    const button = $('diag-beta-toggle');
    button.disabled = true;
    const result = await window.pilot.betaSet(!button.dataset.on).catch(error => ({ok: false, text: error.message}));
    button.disabled = false;
    if (result?.ok === false && result.text) settingRefused(result.text, {target: {card: 'diagnostics'}}); else renderBeta();
  });
  $('diag-test-toggle').addEventListener('click', async () => {
    const button = $('diag-test-toggle');
    button.disabled = true;
    const result = await window.pilot.testSet(!button.dataset.on).catch(error => ({ok: false, text: error.message}));
    button.disabled = false;
    if (result?.ok === false && result.text) settingRefused(result.text, {target: {card: 'diagnostics'}}); else renderBeta();
  });
  window.pilot.onUpdateChannel?.(() => renderBeta());   // switched from the menu (Update Channel): the Diagnostics switches follow
  $('diag-beta-back').addEventListener('click', async () => {
    const result = await window.pilot.betaRollback().catch(error => ({ok: false, text: error.message}));
    if (result?.ok === false && result.text) $('diag-beta-text').textContent = result.text;
  });
  document.addEventListener('click', event => {
    const go = event.target.closest('[data-settings-go]');
    if (go) { pickSettings(go.dataset.settingsGo); document.querySelector('main')?.scrollTo(0, 0); }
  });
  $('ov-backups').addEventListener('click', () => window.pilot.showBackups());
  $('ov-profile').addEventListener('click', () => settingsPage('profile'));

  // Application profile: CV preview, one Save for contact + links (enabled once something changed), the assistant's explainer.
  document.querySelectorAll('[data-contact]').forEach(input => input.addEventListener('input', () => detailsChanged()));
  $('claude-how').addEventListener('click', () => { $('claude-how-text').hidden = !$('claude-how-text').hidden; });
  // The job-site password is on Credentials too (and on Profile → Application assistant): the same two buttons.
  for (const [where, said] of [['credentials-shared', 'credentials-message']]) {
    $(`${where}-show`).addEventListener('click', async () => {
      if ($(`${where}-show`).textContent === t('pagesCommon.hide')) { maskSharedPassword(); return; }   // Show / Hide, as every account row
      const result = await window.pilot.sitePassword('show');
      // Why (7 Nov 2026, #3530): not after the person left Credentials; the answer would write the password into a page already masked.
      if (result?.password && pageNow === 'credentials') { $(where).textContent = result.password; $(`${where}-show`).textContent = t('pagesCommon.hide'); }
      $(said).textContent = plainError(result?.ok ? (result.password ? '' : t('pagesSetup.pasteToRead')) : result?.error || '');
    });
    $(`${where}-copy`).addEventListener('click', async () => {
      const result = await window.pilot.sitePassword('copy');
      $(said).textContent = plainError(result?.ok ? t('pagesCommon.copied') : result?.error || '');
    });
  }
  // Data & backup and Advanced: explainers and the reset options open on demand; Diagnostics shows live status.
  $('reset-review').addEventListener('click', () => { $('reset-options').hidden = !$('reset-options').hidden; });
  $('diag-troubleshoot').addEventListener('click', () => {
    settingsPage('connections');
    const help = document.querySelector('[data-settings-page="connections"] .troubleshoot');
    help.open = true;
    setTimeout(() => help.scrollIntoView({behavior: 'smooth', block: 'start'}), 50);
  });
}

// Settings → Credentials: one row per site Claude made an account on, with the companies it serves (lib/site-accounts.js withCompanies). Passwords hidden until Show; Copy never shows them; Delete asks once.
const when = iso => (iso ? displayDate(new Date(iso), {day: 'numeric', month: 'short', year: 'numeric'}) : '');
// Every password revealed on Credentials goes back behind its mask: the account rows are drawn again without one, the old job-site password is dots and its button says Show.
// Why (7 Nov 2026, #3530, AI persona run 42401302994): the old job-site password stayed in plain text after Show, on leaving Credentials and coming back, though the page says a password is shown only when you press Show.
const MASK = '••••••••';
function maskSharedPassword() {
  $('credentials-shared').textContent = MASK;
  $('credentials-shared-show').textContent = t('pagesCommon.show');
}
function hideCredentialSecrets() {
  const table = $('credentials-table');
  table.replaceChildren(table.firstElementChild);
  maskSharedPassword();
}
async function openCredentials() {
  maskSharedPassword();   // Why (7 Nov 2026, #3530): the old password is masked on every open; the account rows were emptied when the page was left and are drawn from the list below
  const result = await window.pilot.credentials();
  const rows = result?.rows || [];
  const table = $('credentials-table');
  table.replaceChildren(table.firstElementChild, ...rows.map(row => {
    const line = el('div', 'task-row');
    const who = el('span');
    const details = [row.email || t('pagesFinalLabels.emailNotRecorded'), when(row.accountAt || row.created), ({confirmed: t('pagesFinalLabels.accountReady'), pending: t('pagesFinalLabels.waitingConfirm')})[row.state] || '', row.job ? (() => { try { return new URL(row.job).hostname.replace(/^www\./, ''); } catch { return ''; } })() : '']
      .filter(Boolean).join(' · ');
    who.append(el('b', '', row.host), ...(row.test ? [el('small', 'cred-companies', t('pagesSetup.testAccount'))] : []), ...(row.unassigned ? [el('small', 'cred-companies', t('pagesSetup.unassigned'))] : []), ...(row.companies?.length ? [el('small', 'cred-companies', t('pagesSetup.forCompanies', {companies: row.companies.join(', ')}))] : []), el('small', '', details));
    const secret = el('b', '', MASK);
    const shown = el('span', '');
    shown.append(secret);
    const actions = el('span', 'inline');
    const reveal = el('button', 'secondary small-button', t('pagesCommon.show'));
    reveal.addEventListener('click', async () => {
      if (reveal.textContent === t('pagesCommon.hide')) { secret.textContent = MASK; reveal.textContent = t('pagesCommon.show'); return; }
      const answer = await window.pilot.credentialReveal(row.key || row.host, 'show');
      if (!answer?.ok) { $('credentials-message').textContent = plainError(answer?.error || ''); return; }
      secret.textContent = answer.password;
      reveal.textContent = t('pagesCommon.hide');
    });
    const copy = el('button', 'secondary small-button', t('pagesCommon.copy'));
    copy.addEventListener('click', async () => {
      const answer = await window.pilot.credentialReveal(row.key || row.host, 'copy');
      if (!answer?.ok) { $('credentials-message').textContent = plainError(answer?.error || ''); return; }
      await navigator.clipboard.writeText(answer.password);
      $('credentials-message').textContent = t('pagesSetup.passwordCopied', {host: row.host});
    });
    // Delete asks once in place (it cannot be undone): the password goes from this Mac's Keychain; the account on the site stays.
    const remove = el('button', 'danger-outline small-button', t('pagesCommon.delete'));
    remove.addEventListener('click', () => {
      const sure = el('button', 'danger-outline small-button', t('pagesCommon.deleteForever')), keep = el('button', 'secondary small-button', t('pagesCommon.cancel'));
      $('credentials-message').textContent = t('pagesSetup.passwordDelete', {host: row.host});
      keep.addEventListener('click', () => { actions.replaceChildren(reveal, copy, remove); $('credentials-message').textContent = ''; });
      sure.addEventListener('click', async () => {
        sure.disabled = keep.disabled = true;
        const answer = await window.pilot.credentialDelete(row.key || row.host);
        settingDone({...answer, error: answer?.error || t('pagesSetup.deleteFailed')}, {done: t('pagesSetup.passwordDeleted', {host: row.host}), target: {card: 'credentials'}});
        if (answer?.ok) await openCredentials(); else actions.replaceChildren(reveal, copy, remove);
      });
      actions.replaceChildren(keep, sure);
    });
    // An account from before profiles (lib/profile-accounts.js): no application uses it until it is assigned to this profile, or deleted.
    const assign = el('button', 'secondary small-button', t('pagesCommon.assign'));
    assign.addEventListener('click', async () => {
      const answer = await window.pilot.credentialAssign(row.key);
      settingDone(answer, {done: t('pagesSetup.profileAssigned', {host: row.host}), target: {card: 'credentials'}});
      if (answer?.ok) await openCredentials();
    });
    actions.append(...(row.unassigned ? [assign] : []), reveal, copy, remove);
    line.append(who, shown, actions);
    return line;
  }));
  show($('credentials-empty'), !rows.length);
  $('credentials-message').textContent = plainError(result?.ok === false ? result.error : '');
}
