// Settings → connections: Apply with Claude, how often, Always on (the extension's card: extension-setup.js).
import {settingsText} from '../../i18n/settings-native.js';
import {date as displayDate} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {aiFamily} from '../ai-name.js';
import {alwaysOnNeeds, requirementRows} from '../always-on-needs.js';
import {notionConnected, openNotionConnect} from './notion-connect.js';
import {signInWait} from '../sign-in-wait.js';
import {shared} from './shared.js';
import {$, message, show} from './core.js';
import {pill} from '../components.js';
import {API_OF, CLI_OF, ENGINE} from '../ai-engines.js';
import {bindModelMenu} from './model-menu.js';
import {DEFAULT_SCHEDULE, hostedRuns, nextWord, refusedWords, scheduleWith, searchNextAt, whereRuns} from '../schedule-line.js';
import {allowSchedule, init as initScheduleApply} from './schedule-apply.js';
import {browserNow} from './browser-progress.js';
import {browserRow, drawBrowserRow} from './schedule-browser.js';
import {init as initAlwaysOnConfirm} from './always-on-confirm.js';
import {autoConfirmed} from '../apply-settings-model.js';
import {saveDailyTarget} from './focus.js';
import {loadSettings} from './profile.js';
import {noteCheck, openSetting, refreshServices, renderOverview, showRunMode} from './settings.js';
import {toastMessage} from './startup.js';
import {bindSwitch, saveSetting, settingDone, settingSaved} from '../setting-save.js';
import {NO_PLACE} from '../targets.js';
import '../../i18n/ai-switch.js';
import {goStep} from './wizard.js';
import {initGmailOffer} from './gmail-offer.js';
import {bindGmail} from './gmail-imap.js';
import {bindNotify} from './notify-settings.js';
import {showClaudePrereqs} from './claude-prereqs.js';
import {storeName} from '../store-words.js';
import {bindExtension, paintExtensionCardFirst, showExtensionStatus} from './extension-setup.js';
import {bindDesktopAiCard, showDesktopAiCard} from './desktop-ai-card.js';
import {draw as drawChoice, pick as pickWay} from './always-on-choice.js';
import {READ} from './always-on-state.js';
import {runModePress, runningNow} from '../always-on-choice-words.js';
import {bindTest, setReady} from './always-on-test.js';
import {lastChecks} from '../service-status.js';

export {showExtensionStatus};

// A connection's way out: a red button beside Connect/Reconnect, not hidden in a ⋯ menu (owner, 9 Oct 2026).
const wayOut = (label, run) => { const button = document.createElement('button'); button.className = 'danger'; button.textContent = label; button.addEventListener('click', run); return button; };


// ---------- how often each job runs ----------
export function showSchedule() {
  const schedule = {...DEFAULT_SCHEDULE, ...(shared.state.settings.schedule || {})};
  document.querySelectorAll('[data-schedule]').forEach(select => { select.value = String(schedule[select.dataset.schedule]); });
  showScheduleState();
}
// Each task's state beside its frequency: On (where it runs, when next), Off, On demand, or what it's missing.
export function showScheduleState(next = shared.nextRuns || {}) {
  const value = kind => document.querySelector(`[data-schedule="${kind}"]`)?.value;
  const hostedOn = hostedRuns(shared.hosted);
  const place = kind => whereRuns(kind, {hostedOn, formsToo: !!shared.formsCloud, cloudRepo: shared.state?.settings?.cloud?.repo || ''});
  const searchAt = searchNextAt({hostedOn, hostedAt: shared.hosted?.schedule?.next_run_at, appAt: next.search});
  let gmail = null;   // the mail check reads Gmail with its app password (pages/gmail-imap.js), not the Google sign-in
  gmail = lastChecks()?.gmail?.connected ?? null;
  const when = at => nextWord(at);
  const timed = kind => (value(kind) === '0' ? [t('pagesCommon.off')] : [t('pagesCommon.on'), [place(kind), when(next[kind]), refusedWords(shared.formsRefused)].filter(Boolean).join(' · ')]);
  const state = {
    ready: timed('ready'),
    apply: value('apply') !== '0' && !autoConfirmed(shared.state?.settings) ? [t('pagesScheduleApply.needsAuto'), '', '', 'warn'] : timed('apply'),
    search: value('search') === '0' ? [t('pagesCommon.off')] : [t('pagesCommon.on'), [place('search'), when(searchAt)].filter(Boolean).join(' · ')],
    mail: value('mail') === '0' ? [t('pagesCommon.off')] : gmail === false ? [t('pagesCommon.connectGmail'), '', '', 'warn'] : [t('pagesCommon.on'), [place('mail'), when(next.mail)].filter(Boolean).join(' · ')],
  };
  const missing = browserRow(browserNow());   // Ready to send and Apply for me read and fill forms in Jobadabra's browser: without it they cannot run
  document.querySelectorAll('[data-schedule-state]').forEach(node => {
    const kind = node.dataset.scheduleState;
    if (missing && (kind === 'ready' || kind === 'apply') && state[kind][0] === t('pagesCommon.on')) { drawBrowserRow(node, missing); return; }
    const [label, where, at, tone] = state[node.dataset.scheduleState] || [t('pagesCommon.off')];
    node.className = `task-state${tone === 'warn' ? ' is-warn' : label === t('pagesCommon.on') ? ' is-on' : ''}`;
    const detail = [where, at].filter(Boolean).join(' · ');
    node.replaceChildren(label, ...(detail ? [Object.assign(document.createElement('small'), {textContent: detail})] : []));
  });
}
// Automation: the schedules, the daily target and reminders are saved together with Save changes (enabled once
// something changed); with Always on, the GitHub repo is updated to the new schedule too.
// Automation saves each change at once (no Save button). A small toast says what was saved; with Always on, the GitHub
// repository is brought up to date once, a moment after the last change (several changes → one update).
const REPO_DELAY = 1500;
let repoTimer = null;
const AUTOMATION = {view: 'settings', section: 'automation'};   // the tab a pop-up of this page opens
// Both tabs that save at once (Automation, Notifications) show the line; updateRepo is shared, so the tab the person is on says "Updating…".
const saveState = text => { for (const id of ['automation-state', 'notifications-state']) $(id).textContent = text || t('pagesLettersData.autoSave'); };
function updateRepo() {
  if (!shared.state.settings.cloud?.repo) return;
  clearTimeout(repoTimer);
  repoTimer = setTimeout(async () => {
    saveState(t('pagesShortActivity.m83', {"repo": shared.state.settings.cloud.repo}));
    const result = await window.pilot.cloudConnect();
    saveState('');
    if (result.ok) settingSaved({title: t('pagesConnections.githubUpdated'), body: t('pagesDynamicSetup.m81', {"repo": result.repo}), target: AUTOMATION});
    else toastMessage(t('pagesConnections.githubNotUpdated'), t('pagesDynamicSetup.m82', {"error": result.error}), {card: 'cloud'}, 'bad');
  }, REPO_DELAY);
}
async function saveSchedule(select) {
  const kind = select.dataset.schedule, value = select.value;   // read before the question: Settings loading behind it draws the saved rows again
  const chosen = select.selectedOptions[0]?.textContent, task = select.closest('.task-row')?.querySelector('b')?.textContent || t('pagesFinalLabels.schedule');
  if (!await allowSchedule(kind, value)) { showSchedule(); return; }   // "Not now": the row goes back to what is saved
  const schedule = scheduleWith(shared.state.settings.schedule, kind, /^\d+$/.test(value) ? Number(value) : value);
  const saved = await saveSetting(() => window.pilot.saveSettings({schedule}), {body: `${task}: ${chosen}`, target: AUTOMATION});
  shared.state = await window.pilot.state();
  showSchedule();   // what is saved now, also after a refusal
  if (!saved) return;
  if (kind === 'search' || kind === 'mail') updateRepo();   // the other two never run on GitHub
  showScheduleState(shared.nextRuns = nextRunsOf(await window.pilot.runs().catch(() => ({}))));
}
// The GitHub way is connected: draw it, and the first time ask about what Always on opened (pages/always-on-confirm.js); connecting again is not turning it on.
async function cloudTurnedOn() {
  const had = !!shared.state.settings.cloud?.repo;
  shared.state = await window.pilot.state();
  showCloud();
  if (!had && shared.state.settings.cloud?.repo) window.dispatchEvent(new Event('always-on-turned-on'));
}
/** The next time of every schedule, from the app's activity answer. */
export const nextRunsOf = data => ({search: data.nextSearchAt, mail: data.nextMailAt, ready: data.nextReadyAt, apply: data.nextApplyAt});
async function saveReminders() {
  const box = $('set-remind');
  await saveSetting(() => window.pilot.saveSettings({focusReminders: box.checked}), {body: t('pagesDynamicSetup.m83', {"value1": box.checked ? t('pagesDynamicSetup.on') : t('pagesDynamicSetup.off')}), target: AUTOMATION, back: () => { box.checked = !box.checked; }});
  $('focus-remind').checked = $('set-remind').checked;
  shared.state = await window.pilot.state();
}
// Settings → Focus & reminders → Prepare interviews automatically (settings.autoPrep, on by default; lib/auto-prep.js builds the kits).
async function saveAutoPrep() {
  const box = $('set-autoprep');
  await saveSetting(() => window.pilot.saveSettings({autoPrep: box.checked}), {body: t('pagesDynamicSetup.m83prep', {"value1": box.checked ? t('pagesDynamicSetup.on') : t('pagesDynamicSetup.off')}), target: AUTOMATION, back: () => { box.checked = !box.checked; }});
  shared.state = await window.pilot.state();
}
// The target lives in Notion's ⚙️ Search settings: written only when it really changed (it's a slow round trip).
async function saveTarget() {
  const input = $('set-target');
  if (!input.value || input.value === input.dataset.saved) return;
  saveState(t('pagesDynamicSetup.m84', {"storeName": storeName()}));
  const ok = await saveDailyTarget(input);
  saveState('');
  if (!ok) { input.value = input.dataset.saved || ''; return; }
  input.dataset.saved = input.value;
  settingSaved({body: t('pagesDynamicSetup.m85', {"value": input.value}), target: AUTOMATION});
  updateRepo();
}

// ---------- Always on: runs in the user's private GitHub repo, even with the Mac off ----------
export function showCloud() {
  const cloud = shared.state.settings.cloud;
  $('cloud-status').textContent = cloud?.repo
    ? t('pagesDynamicSetup.m86', {"repo": cloud.repo}) : t('pagesConnections.githubDaily');
  $('cloud-connect').textContent = cloud?.repo ? t('pagesCommon.update') : t('pagesCommon.turnOn');
  $('cloud-open').hidden = $('cloud-more').hidden = !cloud?.repo;
  $('cloud-more').replaceChildren(...(cloud?.repo ? [wayOut(t('pagesFinalLabels.turnOffAlways'), () => $('cloud-off').click())] : []));
  showCloudPill();
  showCloudNeeds();
  $('auto-search').disabled = !!cloud?.repo;
  showTelegramCloud();
  drawAlwaysOn();   // Why (5 Nov 2026, review): Run mode, the choice and the place and time under Find jobs all follow GitHub being turned on or off (13 Dec 2026: one draw for them)
}
// Every part outside the two cards that says whether Always on runs, and where: Run mode, the choice and Schedules. Drawn after a change on GitHub (above) and after each read of our servers' state.
function drawAlwaysOn() {
  showRunMode();
  drawChoice();
  showScheduleState();
}
// What Always on needs before GitHub can run anything: Notion, the person's own API key and GitHub, three sibling rows that each say what is missing and carry their own button
// (owner, 4 Nov 2026: "Notion should not be inside Github. They should be siblings. Both of them are needed"). A friend once pressed "Turn on", read a path in plain text and did not know what to do.
// The API key Always on needs for the chosen family.
const aiKey = () => { const {key, provider} = ENGINE[API_OF[aiFamily()]]; return {name: key, provider, cli: ENGINE[CLI_OF[aiFamily()]]?.program || provider}; };
const cloudMissing = () => alwaysOnNeeds(shared.state, aiKey());   // renderer/always-on-needs.js
function showCloudNeeds() {
  const on = !!shared.state.settings.cloud?.repo, {rows, done} = requirementRows(shared.state, aiKey(), {githubOn: on});
  $('aon-own-count').textContent = done === 3 ? t('pagesConnections.allThree') : t('pagesDynamicSetup.m87', {"done": done}); // about Notion
  for (const row of rows) {
    const id = row.id === 'ai' ? 'key' : 'notion', go = $(`aon-${id}-go`);
    $(`aon-${id}-pill`).replaceChildren(pill(row.pill[0], row.pill[1], {dot: true}));
    $(`aon-${id}-line`).textContent = row.line;
    if (row.id === 'ai') $('aon-key-title').textContent = row.title;
    show(go, !!row.button);
    if (row.button) go.textContent = row.button;
    go.onclick = () => openSetting(row.id === 'ai' ? 'ai' : 'notion');
  }
  setReady([...rows.filter(row => row.pill[1] !== 'good').map(row => (row.id === 'ai' ? settingsText('apiKey') : row.title)), ...(on ? [] : ['GitHub'])]);   // the Test button needs all three
  $('aon-key-alt').dataset.need = rows[1].alt ? '1' : '';   // shown by always-on-choice.js draw(), which knows whether our servers can take it
  drawChoice();
  $('aon-key-alt').onclick = () => pickWay('ours');
}
function showCloudPill() {
  const on = !!shared.state.settings.cloud?.repo;
  $('cloud-pill').replaceChildren(cloudWaiting && !on ? pill(t('pagesConnections.settingUp'), 'info', {dot: true}) : on ? pill(t('pagesCommon.on'), 'good', {dot: true}) : pill(t('pagesCommon.off'), 'neutral'));
}

// "Connected to …", or, when the setup found a repository from an earlier setup, which one and since when.
function connectedTo(result) {
  if (!result.existing) return t('pagesDynamicSetup.m88', {"repo": result.repo});
  const since = displayDate(new Date(result.existing.createdAt), {day: 'numeric', month: 'short', year: 'numeric'});
  return t('pagesDynamicSetup.m89', {"repo": result.repo, "since": since});
}

// Telegram buttons, always on (the user's own Cloudflare Worker; lib/telegram-cloud.js).
function showTelegramCloud() {
  const on = shared.state.settings.telegramCloud;
  show($('tg-cloud'), !!shared.state.settings.cloud?.repo);
  $('tg-cloud-status').textContent = on ? t('pagesDynamicSetup.m90', {"value1": on.url.replace('https://', '')})
    : t('pagesConnections.botLocal');
  $('tg-cloud-pill').replaceChildren(on ? pill(t('pagesCommon.on'), 'good', {dot: true}) : pill(t('pagesCommon.off'), 'neutral'));
  // Off: "Set up" opens the steps and the token field (Turn on sits beside the field). On: Update in the row, Turn off in ⋯.
  show($('tg-cloud-setup'), !on);
  if (on) show($('tg-cloud-form'), false);
  if (on) $('tg-cloud-actions').prepend($('tg-cloud-on')); else $('tg-cloud-form').querySelector('.inline').append($('tg-cloud-on'));
  $('tg-cloud-on').textContent = on ? t('pagesCommon.update') : t('pagesCommon.turnOn');
  show($('tg-cloud-more'), !!on);
  $('tg-cloud-more').replaceChildren(...(on ? [wayOut(t('pagesFinalLabels.turnOffTelegram'), () => $('tg-cloud-off').click())] : []));
  refreshServices();  // Settings → Connections: the GitHub and Cloudflare cards move between Available and Connected
}
let cloudUrls = null;
let cloudWaiting = false;
let cloudSince = 0;

let googleOnly;   // the one part left unticked on Google's screen: Reconnect asks only for it (src/sources/google_scopes.py)
export async function showGoogle() {
  const google = await window.pilot.googleStatus().catch(() => ({connected: false}));
  const left = google.connected ? google.scopes?.missing || [] : [];
  googleOnly = left.length === 1 ? left[0] : undefined;
  $('google-status').textContent = google.connected ? t('pagesShortActivity.m87', {"value1": left.length ? '⚠' : '✓', "value2": google.email ? t('pagesShortActivity.m88', {"email": google.email}) : '', "value3": left.length ? `. ${google.scopes.say}` : ''}) : google.error ? t('pagesConnections.signInExpired') : t('pagesCommon.notConnected');
  $('google-status').classList.toggle('on', !!google.connected);
  $('google-connect').textContent = google.connected ? t('pagesConnections.reconnect') : t('pagesConnections.connectGoogle');
  // A way out, like Always on's and Telegram buttons' (owner, 7 Oct 2026: "there is no way for me to disconnect from Gmail").
  $('google-more').hidden = !google.connected;
  $('google-more').replaceChildren(...(google.connected ? [wayOut(t('pagesFinalLabels.disconnectCalendar'), disconnectGoogle)] : []));
  noteCheck({google: {connected: !!google.connected, email: google.email || ''}});  // the cards above follow
}
// Telegram's way out, the same ⋯ menu as Gmail's (owner, 7 Oct 2026).
export function showTelegram() {
  const on = !!(shared.state.secrets.TELEGRAM_BOT_TOKEN && shared.state.settings.telegramChatId);
  $('telegram-more').hidden = !on;
  $('telegram-more').replaceChildren(...(on ? [wayOut(t('pagesFinalLabels.disconnectTelegram'), disconnectTelegram)] : []));
}
async function disconnectTelegram() {
  message('telegram-message', t('pagesConnections.disconnecting'), 'waiting');
  const result = await window.pilot.telegramDisconnect().catch(error => ({ok: false, error: error.message}));
  message('telegram-message', '');
  if (result.ok) await loadSettings();
  settingDone(result, {done: t('pagesDynamicSetup.m91', {"value1": result.github === true ? t('pagesDynamicSetup.fromMacAlways') : ''}) +
    t('pagesDynamicSetup.m92', {"value1": result.bot ? ` @${result.bot}` : ''}), target: {card: 'telegram'}});
}
async function disconnectGoogle() {
  message('google-message', t('pagesConnections.disconnecting'), 'waiting');
  const result = await window.pilot.googleDisconnect().catch(error => ({ok: false, error: error.message}));
  message('google-message', '');
  settingDone(result, {done: t('pagesDynamicSetup.m93', {"value1": result.github === true ? t('pagesDynamicSetup.hereAlways') : '', "value2": result.revoked ? '' : t('pagesDynamicSetup.googleRevokeHelp')}), target: {card: 'google'}});
  showGoogle();
}
function alertLine(name, text) { const line = document.querySelector(`[data-secret="${name}"]`); line.textContent = text; line.classList.remove('on'); line.classList.add('is-plain'); document.dispatchEvent?.(new CustomEvent('message-said', {detail: {id: name, tone: 'error', line}})); }

// Run at start-up, in the order the window has always done it (app.js calls each page's init in turn).
export async function init() {
  initGmailOffer();   // the first Submit and a page asking for a mailed code open the Gmail dialog (lib/gmail-offer.js tells the window)
  bindGmail({wayOut, noteCheck});   // Settings → Gmail: an app password and its 3-step dialog (pages/gmail-imap.js)
  paintExtensionCardFirst();   // the last known state at once; the live read below confirms or corrects it
  showDesktopAiCard().catch(() => {});   // Claude desktop app card (4/6)
  // No "Check again": the checklist refreshes by itself when you come back to the window (e.g. after installing
  // Claude Code or the Chrome extension), while the Settings checklist is open.
  window.addEventListener('focus', () => { if (document.getElementById('claude-prereqs-settings')?.hidden === false) showClaudePrereqs(); });   // back from installing: checked again
  showClaudePrereqs();
  setInterval(() => {
    if (document.querySelector('.view[data-view="settings"]').hidden) return;
    showExtensionStatus();
    if (!document.querySelector('[data-settings-page="overview"]').hidden) renderOverview().catch(() => {});
  }, 10000);
  // The run mode is a choice, not a signpost. "Always on" (when it is off) opens the card that sets it up;
  // "While app is open" (when Always on is on) turns it off, after saying what that changes — before this, either
  // click only scrolled to the Always on card, so the mode could not be switched from here at all (1 Oct 2026).
  document.querySelectorAll('[data-run-mode]').forEach(button => button.addEventListener('click', async () => {
    const does = runModePress(button.dataset.runMode, runningNow(shared));
    if (does === 'ours') openSetting('hosted');   // the card sets it up, or turns it off
    if (does !== 'off') return;
    const result = await window.pilot.cloudTurnOffConfirmed().catch(() => null);
    if (!result?.ok) return;
    shared.state = await window.pilot.state();
    showCloud();
    settingSaved({title: t('pagesConnections.localRuns'), body: t('pagesAuditFirst.a47'), target: AUTOMATION});
  }));
  // With nothing running it only shows the two ways: a link to read about it picks none of them, and asks for no key.
  $('run-mode-more').addEventListener('click', () => openSetting({ours: 'hosted', own: 'cloud', both: 'cloud'}[runningNow(shared)] || 'always-on'));
  window.addEventListener(READ, drawAlwaysOn);
  document.querySelectorAll('[data-schedule]').forEach(select => select.addEventListener('change', () => saveSchedule(select)));
  initScheduleApply({changed: showSchedule});
  initAlwaysOnConfirm({changed: showSchedule, failed: error => toastMessage(t('pagesPlans.saveFailed'), error, {view: 'settings', section: 'notify'}, 'bad')});
  document.addEventListener('forms-cloud', () => showScheduleState());
  document.addEventListener('apply-saved', async () => { shared.state = await window.pilot.state(); showScheduleState(); });   // Full automation turned off: Apply for me says what it misses
  $('set-remind').addEventListener('change', saveReminders);
  $('set-autoprep').checked = shared.state?.settings?.autoPrep !== false;
  $('set-autoprep').addEventListener('change', saveAutoPrep);
  bindNotify({updateRepo});
  $('set-target').addEventListener('change', saveTarget);
  $('tg-cloud-setup').addEventListener('click', () => {
    const form = $('tg-cloud-form');
    show(form, form.hidden);
    if (!form.hidden) $('tg-cloud-token').focus();
  });
  $('tg-cloud-on').addEventListener('click', async () => {
    $('tg-cloud-on').disabled = true;
    message('tg-cloud-message', t('pagesConnections.botCloudflare'));
    const result = await window.pilot.telegramCloudOn($('tg-cloud-token').value);
    $('tg-cloud-on').disabled = false;
    if (result.ok) { $('tg-cloud-token').value = ''; shared.state = await window.pilot.state(); showTelegramCloud(); }
    message('tg-cloud-message', result.ok ? t('pagesConnections.telegramTry') : result.error, result.ok ? 'ok' : 'error');
  });
  $('tg-cloud-off').addEventListener('click', async () => {
    const off = await window.pilot.telegramCloudOff().then(() => ({ok: true}), error => ({ok: false, error: error.message}));
    shared.state = await window.pilot.state(); showTelegramCloud();
    settingDone(off, {done: t('pagesConnections.botOff'), target: {card: 'telegram'}});
  });
  $('cloud-connect').addEventListener('click', async () => {
    if (cloudMissing().length) { showCloudNeeds(); message('cloud-message', t('pagesConnections.finishSetup'), 'bad'); return; } // about Notion
    $('cloud-connect').disabled = true;
    if (!cloudWaiting) message('cloud-message', t('pagesConnections.openingGithub'));
    const result = await window.pilot.cloudConnect();
    $('cloud-connect').disabled = false;
    if (result.needsRepo) {
      // Signed in, not installed yet: open GitHub's install page (its repository picker) and wait for the install.
      cloudUrls = result;
      show($('cloud-steps'));
      if (!cloudWaiting) { window.pilot.openExternal(result.installUrl); cloudSince = Date.now(); }
      message('cloud-message', t('pagesConnections.githubSigned'), 'waiting');
      cloudWaiting = true;
      showCloudPill();
      if (Date.now() - cloudSince < 10 * 60 * 1000) setTimeout(() => $('cloud-connect').click(), 5000);
      else { cloudWaiting = false; showCloudPill(); message('cloud-message', t('pagesConnections.notInstalled'), 'error'); }
      return;
    }
    cloudWaiting = false;
    showCloudPill();
    if (result.needsChoice) {
      show($('cloud-steps'), false);
      $('cloud-repo').replaceChildren(...result.repos.map(name => Object.assign(document.createElement('option'), {value: name, textContent: name})));
      show($('cloud-choose'));
      message('cloud-message', t('pagesConnections.chooseRepo'), '');
      return;
    }
    if (!result.ok) { message('cloud-message', result.error, 'error'); return; }
    show($('cloud-steps'), false);
    await cloudTurnedOn();
    message('cloud-message', `${connectedTo(result)} ✓ ` +
      t('pagesDynamicSetup.m94', {"length": result.secrets.length}), 'ok');
  });
  window.pilot.onCloudStep(step => {
    if (step.code) {
      // The sign-in code, big and bold, with Copy: it's what the user has to find and type on github.com.
      const box = $('cloud-message');
      box.className = 'message';
      const code = Object.assign(document.createElement('b'), {className: 'device-code', textContent: step.code});
      const copy = Object.assign(document.createElement('button'), {className: 'link', textContent: t('pagesCommon.copy')});
      copy.addEventListener('click', () => { navigator.clipboard.writeText(step.code); copy.textContent = t('pagesProfile.copied'); });
      box.replaceChildren(t('pagesConnections.githubCode'), document.createElement('br'),
        code, ' ', copy, document.createElement('br'), Object.assign(document.createElement('span'), {className: 'muted small', textContent: step.url}));
    }
    else message('cloud-message', step.text);
  });
  $('cloud-use').addEventListener('click', async () => {
    $('cloud-use').disabled = true;
    const result = await window.pilot.cloudConnect($('cloud-repo').value);
    $('cloud-use').disabled = false;
    if (!result.ok) { message('cloud-message', result.error, 'error'); return; }
    show($('cloud-choose'), false);
    await cloudTurnedOn();
    message('cloud-message', t('pagesDynamicSetup.m95', {"connectedTo": connectedTo(result), "length": result.secrets.length}), 'ok');
  });
  $('cloud-create').addEventListener('click', () => window.pilot.openExternal(cloudUrls.createUrl));
  $('cloud-install').addEventListener('click', () => window.pilot.openExternal(cloudUrls.installUrl));
  $('cloud-open').addEventListener('click', () => window.pilot.openExternal(`https://github.com/${shared.state.settings.cloud.repo}`));
  $('cloud-off').addEventListener('click', async () => {
    const off = await window.pilot.cloudOff().then(() => ({ok: true}), error => ({ok: false, error: error.message}));
    shared.state = await window.pilot.state();
    showCloud();
    settingDone(off, {done: t('pagesConnections.githubOff'), target: {card: 'cloud'}});
  });
  window.pilot.onTelegramWaiting(username => {
    message('telegram-message', t('pagesDynamicSetup.m96', {"username": username}));
    window.pilot.openExternal(`https://t.me/${username}`);
  });
  bindSwitch($('auto-search'), on => window.pilot.setAutomation({autoSearch: on}), {target: AUTOMATION});
  bindSwitch($('open-login'), on => window.pilot.setAutomation({openAtLogin: on}), {target: AUTOMATION});
  // While a sign-in waits (Google's page closed, "Back to safety"), the same button is Cancel sign-in: never stuck, never a second sign-in.
  const waitGoogle = signInWait($('google-connect'), () => window.pilot.googleConnectCancel());
  const waitNotion = signInWait($('set-notion-oauth'), () => window.pilot.notionOAuthCancel());
  // Google calls the app unverified: say so before the browser opens, with the three clicks that get through it.
  $('google-connect').addEventListener('click', () => $('google-warning-dialog').showModal());
  // The job-alert guide: each site's own page, in the browser (fixed addresses in index.html).
  document.addEventListener('browser-progress', () => showScheduleState());   // Jobadabra's browser came, or its download moved
  $('alerts-guide').addEventListener('click', event => {
    const url = event.target.closest('[data-open-url]')?.dataset.openUrl;
    if (url && /^https:\/\//.test(url)) window.pilot.openExternal(url);
  });
  $('google-warning-go').addEventListener('click', async () => {
    $('google-warning-dialog').close();
    message('google-message', t('pagesConnections.googleWarning'));
    const result = await waitGoogle(() => window.pilot.googleConnect({only: googleOnly}));
    message('google-message', result.ok ? t('pagesProfile.connected') : result.error, result.ok ? 'ok' : result.cancelled ? '' : 'error');
    showGoogle();
  });
  $('set-notion-oauth').addEventListener('click', async () => {
    // Not connected yet (Notion later): the same prompt as everywhere, with the advantages.
    if (!notionConnected()) { openNotionConnect({reason: 'none', where: 'settings', from: 'settings', then: () => loadSettings()}); return; }
    message('set-notion-message', t('pagesConnections.waitingNotion'), 'waiting');
    const result = await waitNotion(() => window.pilot.notionOAuth({from: 'settings-reconnect'}));
    message('set-notion-message', result.ok ? t('pagesProfile.reconnected') : result.cancelled ? '' : result.error || t('pagesProfile.notConnected'), result.ok ? 'ok' : 'error');
    if (result.ok) { shared.state = await window.pilot.state(); loadSettings(); }
  });
  $('set-notion-save').addEventListener('click', async () => {
    const value = $('set-notion').value.trim();
    if (!value) return;
    const result = await window.pilot.notionConnect(value);
    if (!result.ok) { alertLine('NOTION_TOKEN', result.error || t('pagesDynamicSetup.m97', {"value1": (result.missing || []).join(', ') || t('pagesDynamicSetup.columnsMissing')})); return; }
    $('set-notion').value = '';
    loadSettings();
    // Connected with the data still on this Mac: the move, in the same prompt as every connect (pages/notion-connect.js "Move to Notion").
    if (result.stayedOnMac) { shared.state = await window.pilot.state(); openNotionConnect({reason: 'move', where: 'settings', from: 'settings', then: () => loadSettings()}); }
  });
  for (const [id, name, check] of [['anthropic', 'ANTHROPIC_API_KEY', 'checkAnthropic'], ['openai', 'OPENAI_API_KEY', 'checkOpenAI'], ['gemini', 'GEMINI_API_KEY', 'checkGemini'],
    ['openrouter', 'OPENROUTER_API_KEY', 'checkOpenRouter'], ['serpapi', 'SERPAPI_API_KEY', false], ['brave', 'BRAVE_SEARCH_API_KEY', false]]) {
    $(`set-${id}-save`).addEventListener('click', async () => {
      const value = $(`set-${id}`).value.trim();
      if (!value) return;
      const checked = check ? await window.pilot[check](value) : {ok: true};   // a free call: is the key valid?
      if (!checked.ok) {
        alertLine(name, checked.error || t('pagesFinalLabels.keyRejected'));
        toastMessage({title: t('aiSwitch.keyRejected', {reason: checked.error || t('pagesFinalLabels.keyRejected')}), body: '', tone: 'bad', target: NO_PLACE.itself});
        return;
      }
      try {
        await window.pilot.saveSecret(name, value);
      } catch (error) {
        alertLine(name, error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
        return;
      }
      $(`set-${id}`).value = '';
      // The AI chooser switches to this key's card when the person was trying it (pages/ai-engine.js; owner, 11 Dec 2026): its "Switched to" says it, once.
      const saved = {name, switching: false};
      if (check) dispatchEvent(new CustomEvent('ai-key-saved', {detail: saved}));
      if (check && !saved.switching) toastMessage({title: t('aiSwitch.keyWorks'), body: '', tone: 'good', target: NO_PLACE.itself});   // its one test call passed (owner, 8 Dec 2026)
      loadSettings();
    });
  }
  bindModelMenu();
  bindExtension();
  bindTest();
  bindDesktopAiCard();
  $('open-data').addEventListener('click', () => window.pilot.showFolder('data'));
  $('rerun-wizard').addEventListener('click', () => { show($('app'), false); show($('wizard')); goStep('welcome'); });
  $('ov-review-setup').addEventListener('click', () => $('rerun-wizard').click());  // the same, from Settings → Overview
}
