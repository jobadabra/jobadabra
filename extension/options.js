// The extension's own page: only what Chrome alone can do (owner, 8 Dec 2026: "Majority of the settings should be desktop app-based not extension based"; "Only Chrome-only stays").
// The connection to the Jobadabra app (filled in by itself when this page opens, or by Reconnect), the two Chrome permissions (asked by Chrome from a click here), a door to the
// app's Settings, and the URL and token under Advanced. The fill switches live in the app (Settings → Apply → Filling) and are asked on each fill (fill-settings.js); the
// page follows the app's language. Guard: desktop/test/unit/extension/extension-localized-ui.test.js.
import {displayError} from './display-errors.js';
import {pair, api} from './flow.js';
import {anotherWorks} from './one-copy.js';
import {startDisplayPage} from './display-page.js';
import {localize} from './i18n.js';

const $ = id => document.getElementById(id);
const i18n = startDisplayPage(document);
const t = (key, values) => i18n.t(key, values);
let connectionState = 'checking', connectionDetail = ['looking'], resting = false;
function renderLanguage() {
  localize(document, i18n);
  pairWords(connectionState, ...connectionDetail);
  versionLine();
}
// This copy's version and, while the app answers, whether it is the newest: kept by the report every 30 s (tab-report.js, store-update.js standingOf).
async function versionLine() {
  const {version} = chrome.runtime.getManifest(), {versionStanding} = await chrome.storage.local.get('versionStanding').catch(() => ({}));   // storage that fails: the version alone
  const key = connectionState === 'connected' && versionStanding?.version === version && {current: 'version.current', update: 'version.update', 'on-way': 'version.onWay'}[versionStanding.standing];
  $('version').textContent = t(key || 'version.only', {version});
}
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.versionStanding) versionLine(); });
anotherWorks().then(found => { resting = found; $('other-copy').hidden = !found; pairWords(connectionState, ...connectionDetail); });   // two Jobadabra extensions here, and this one rests (one-copy.js)
i18n.subscribe(renderLanguage);
const APP_URL = 'http://127.0.0.1';
const usesApp = url => !url || url.startsWith(APP_URL);   // the same rule as flow.js: not our own Worker
// The URL and token cannot be edited or saved before their own read succeeds; locale IO is independent.
const settingsFields = ['workerUrl', 'token'];
let settingsReady = false;
for (const id of settingsFields) $(id).disabled = true;
const storedSettings = chrome.storage.local.get(['workerUrl', 'token']);
// A permission switch: an optional permission, granted only by Chrome's own prompt from this click, taken back when turned off.
function permissionSwitch(id, wanted) {
  chrome.permissions.contains(wanted).then(on => { $(id).checked = on; }).catch(() => {});
  $(id).addEventListener('change', async () => {
    const on = $(id).checked;
    const ok = await (on ? chrome.permissions.request(wanted) : chrome.permissions.remove(wanted)).catch(() => false);
    if (on && !ok) $(id).checked = false;
  });
}
permissionSwitch('anySite', {origins: ['https://*/*']});   // every site
permissionSwitch('carryLogins', {permissions: ['cookies']});   // cookies: ready-handoff.js uses them only when granted

// The pair button is the escape hatch (a reinstalled app, another Mac, a new workspace), not a step: the extension pairs itself whenever the app turns its token down.
// So it only looks like a call to action when there is one; with the app answering it is a small Reconnect beside the answer.
function pairWords(state, key = '', values = {}) {
  connectionState = state; connectionDetail = [key, values];
  const button = $('pair');
  button.className = state === 'disconnected' ? '' : 'secondary small';
  button.disabled = state === 'checking';
  button.textContent = t(state === 'connected' ? 'reconnect' : state === 'checking' ? 'connecting' : 'connect');
  if (resting && state === 'connected') {   // Why (12 Dec 2026, owner): a copy that rests is not shown as the one at work
    $('pair-status').textContent = t('resting'); $('status').className = 'status resting';
    return;
  }
  $('pair-status').textContent = key ? t(key, key === 'connectError' ? {...values, error: displayError(values.error, t)} : values) + (state === 'connected' ? ' ✓' : '') : '';
  $('status').className = `status ${state === 'connected' || state === 'worker' ? 'on' : state === 'disconnected' ? 'off' : ''}`;
}
async function connectToApp() {
  pairWords('checking', 'looking');
  try {
    const {workerUrl, token} = await pair();
    $('workerUrl').value = workerUrl;
    $('token').value = token;
    pairWords('connected', 'connected');
    versionLine();
    await api({workerUrl, token}, '/extension/review', {method: 'POST', body: '{}'}).catch(() => {});
  } catch (error) {
    pairWords('disconnected', 'connectError', {error});
    versionLine();
  }
}
$('pair').addEventListener('click', connectToApp);
// "Open Jobadabra Settings →": the app comes forward on Settings → Apply → Filling (desktop/lib/ext-server-handlers.js SETUP_CARDS).
$('open-settings').addEventListener('click', async () => {
  $('open-state').textContent = '';
  const config = await chrome.storage.local.get(['workerUrl', 'token']);
  const opened = usesApp(config.workerUrl) ? await api(config, '/extension/open', {method: 'POST', body: JSON.stringify({session: 'setup:apply-settings'})}).then(answer => answer?.ok === true).catch(() => false) : false;
  if (!opened) $('open-state').textContent = t('openFailed');
});
// Opening the page refreshes the connection, and heals a token the app rotated (reinstall, reset, another Notion workspace), because pair() saves what it finds.
// A URL of your own is left alone, and Advanced opens to show it.
storedSettings.then(stored => {
  $('workerUrl').value = stored.workerUrl || '';
  $('token').value = stored.token || '';
  settingsReady = true;
  for (const id of settingsFields) $(id).disabled = false;
  if (usesApp(stored.workerUrl) || !stored.token) connectToApp();
  else { pairWords('worker', 'worker'); $('advanced').open = true; }
}).catch(() => pairWords('disconnected', 'connectError', {error: t('noAnswer')}));
renderLanguage();
// Existing review polling refreshes managed tabs; this page also refreshes when the person returns from the app's Settings.
window.addEventListener('focus', async () => {
  const config = await chrome.storage.local.get(['workerUrl', 'token']);
  if (usesApp(config.workerUrl) && config.token) await api(config, '/extension/review', {method: 'POST', body: '{}'}).catch(() => {});
});

// No Save button (owner, 8 Dec 2026: "should we remove the "save connection details" button ? There is no point of it"): the app fills both fields and
// saves them itself; a URL or token typed by hand is saved when the field is left.
async function saveConnection() {
  if (!settingsReady) return;
  await chrome.storage.local.set({workerUrl: $('workerUrl').value.trim(), token: $('token').value.trim()});
  $('saved').textContent = t('saved');
  setTimeout(() => { $('saved').textContent = ''; }, 2000);
}
for (const id of ['workerUrl', 'token']) $(id).addEventListener('change', saveConnection);
