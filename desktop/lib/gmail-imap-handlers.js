// Gmail read with an app password, the app's side (owner, 8 Dec 2026: "IMAP + app password (Recommended)"; plan docs/superpowers/plans/2026-12-08-gmail-imap.md 2/4).
// The engine owns the two secret-store items (src/sources/gmail_imap.py KEYCHAIN, `check --save`, `forget`); here: Settings → Gmail's state, its Test and save, and Disconnect.
// The app password goes from the app to the engine on stdin, never in the engine's command line, the environment, a log or the store; the engine saves it
// through src/secret_store.py like every other secret. Guard: test/unit/main/gmail-imap-handlers.test.js.
import {featureUsed} from './feature-steps.js';
import {execFileSync} from 'node:child_process';
import {read} from './keychain.js';
import {forgetMailPush} from './mail-push.js';
import * as hostedGmail from './hosted-gmail.js';
import {googleSecrets} from './google-keys.js';
import {trackFlow} from './flow-health.js';
import {GMAIL_THROUGH_TRUTO, READ_CALENDAR, TRUTO_REPO_SECRETS, cancel as cancelTruto, connectGmail, postJson, trutoSecrets, trutoState} from './gmail-truto.js';
import {openOrThrow} from './open-outside.js';

export const GMAIL_KEYCHAIN = {GMAIL_ADDRESS: 'jobadabra.gmail.address', GMAIL_APP_PASSWORD: 'jobadabra.gmail.app-password'};
export const keychainItem = service => read(service, {exec: execFileSync}) || '';   // a test run or a twin reads none of the owner's (lib/keychain.js)
const keychain = keychainItem;

/** {connected, email} from the secret store alone, no sign-in: connected when both items are kept. `readItem(service)` defaults to this computer's store. */
export function gmailState(readItem = keychain) {
  const email = readItem(GMAIL_KEYCHAIN.GMAIL_ADDRESS), password = readItem(GMAIL_KEYCHAIN.GMAIL_APP_PASSWORD);
  return email && password ? {connected: true, email} : {connected: false};
}

/** Whether Gmail is connected, by the route that reads it now (Truto's, or the app password while that is switched back on): the one place that answers it for
 * Settings, the window and the offers. Why (13 Dec 2026): lib/gmail-offer.js read the app password by itself, so a person connected through Truto was asked to
 * connect again. `truto` is the route switch (tests pass their own). */
export const gmailNow = (readItem = keychain, truto = GMAIL_THROUGH_TRUTO) => (truto ? trutoState(readItem) : gmailState(readItem));

/** Gmail's address and app password for Always on (the GitHub repo's secrets GMAIL_ADDRESS, GMAIL_APP_PASSWORD; src/sources/gmail_imap.py
 * credentials reads them there): both or nothing. Never logged. */
export function gmailSecrets(readItem = keychain) {
  const values = Object.fromEntries(Object.entries(GMAIL_KEYCHAIN).map(([name, service]) => [name, readItem(service)]));
  return Object.values(values).every(Boolean) ? values : {};
}

/** Every mail secret Always on gets from this computer (main.js setExtraSecrets): the Google sign-in (Calendar) and Gmail's connection of the route that
 * is on: Truto's (plan 6/6) or, switched off but kept, the app password. `truto` is the route switch (tests pass their own). */
export const alwaysOnMailSecrets = (readItem = keychain, truto = GMAIL_THROUGH_TRUTO, calendar = READ_CALENDAR) => ({...(calendar ? googleSecrets() : {}), ...(truto ? trutoSecrets(readItem) : gmailSecrets(readItem))});

/** The engine's one JSON answer line, or null when it printed none (a crash). */
export function answerOf(stdout) {
  try { return JSON.parse(String(stdout || '').trim().split('\n').pop()); } catch { return null; }
}

/**
 * Settings → Gmail's Test: one sign-in with this address and app password and, when it works, both kept (the engine's `check --save`).
 * `run(args, input)` runs `python -m <args>` with `input` on its stdin and resolves {code, stdout}.
 * @returns {Promise<{ok: true, email: string} | {ok: false, code: string, said?: string}>} code: missing (an empty field, nothing run), password, refused, all-mail, offline, unreachable or failed (no answer)
 */
export async function gmailConnect({address = '', password = ''} = {}, run) {
  if (!String(address).includes('@') || !String(password).trim()) return {ok: false, code: 'missing'};
  const {stdout} = await run(['src.sources.gmail_imap', 'check', '--save'], JSON.stringify({address: String(address), password: String(password)}));
  return answerOf(stdout) || {ok: false, code: 'failed'};
}

// The person's own browser (Electron's shell, loaded on first use so this file's tests run without Electron).
const openInBrowser = async url => openOrThrow((await import('electron')).shell, url);

/** The IPC of Settings → Gmail (registered by lib/apply-handlers.js beside Google's): gmailStatus, gmailConnect, gmailConnectCancel, gmailDisconnect.
 * Through Truto while GMAIL_THROUGH_TRUTO (lib/gmail-truto.js); the app password's handlers below stay, switched off. */
export function registerGmailHandlers({DEMO, ipcMain, pipeline, storage, appLog, cloud = () => false, github = null, openExternal = openInBrowser, post = postJson, truto = GMAIL_THROUGH_TRUTO}) {
  if (truto) return registerTrutoHandlers({DEMO, ipcMain, pipeline, storage, appLog, openExternal, post, cloud, github});
  const run = (args, input) => pipeline.run(storage, args, () => {}, {}, {onChild: child => { child.stdin.on('error', () => {}); child.stdin.end(input); }});
  // Demo mode: never this computer's store (the reference screenshots). The demo account has Gmail connected, as it had through the Google
  // sign-in, so Focus and Suggestions draw as before; JOBADABRA_DEMO_GMAIL=off shows the card not connected.
  // gmailConnect and gmailDisconnect are answered by demo mode's guard before they get here (lib/demo.js BLOCKED).
  ipcMain.handle('gmailStatus', () => (DEMO ? (process.env.JOBADABRA_DEMO_GMAIL !== 'off' ? {connected: true, email: 'alex.morgan@example.com'} : {connected: false}) : gmailNow(keychain, false)));
  ipcMain.handle('gmailConnect', async (_event, given = {}) => {
    const answer = await trackFlow('gmail', 'app-password', attempt => { attempt.step('save'); return gmailConnect(given, run); }).catch(() => null);
    appLog('connections', 'Gmail app password tested', {ok: !!answer?.ok, code: answer?.code || ''});   // never the address's password, never Gmail's text
    if (answer?.ok) featureUsed('gmail');
    // With Always on, the saved app password goes to the GitHub repo too (lib/github.js updateRepo, as a Google sign-in does).
    if (answer?.ok && cloud() && github) github.updateRepo(storage).catch(error => appLog('connections', 'Gmail not sent to GitHub', {error: error.message}));
    return answer || {ok: false, code: 'failed'};
  });
  ipcMain.handle('gmailDisconnect', async () => {
    const {code, stdout} = await pipeline.run(storage, ['src.sources.gmail_imap', 'forget']);
    // Forgotten in the repo too, or Always on would go on reading the mail (lib/github.js removeRepoSecrets). A removal that failed fails the
    // Disconnect, so the person presses it again instead of being told it is done while the cloud still reads the mail (Gitar, #4544).
    const inRepo = code === 0 && cloud() && github ? await github.removeRepoSecrets(storage, Object.keys(GMAIL_KEYCHAIN))
      .catch(error => { appLog('connections', 'Gmail secrets not removed from GitHub', {error: error.message}); return 'failed'; }) : false;
    appLog('connections', 'Gmail disconnected', {from: 'settings', code, github: inRepo});
    return code === 0 && answerOf(stdout)?.ok && inRepo !== 'failed' ? {ok: true, github: inRepo} : {ok: false, code: 'failed'};
  });
}

/** Settings → Gmail through Truto: the state from the secret store, Connect in the person's browser (lib/gmail-truto.js), Cancel, and Disconnect (the engine
 * removes the connection at Truto first, then the items here). With Always on, the connection goes to the person's GitHub repo too, and Disconnect removes it
 * there as well (plan 6/6, as the app password did). */
function registerTrutoHandlers({DEMO, ipcMain, pipeline, storage, appLog, openExternal, post, cloud = () => false, github = null}) {
  const run = (args, input = '') => pipeline.run(storage, args, () => {}, {}, {onChild: child => { child.stdin.on('error', () => {}); child.stdin.end(input); }});
  ipcMain.handle('gmailStatus', () => (DEMO ? (process.env.JOBADABRA_DEMO_GMAIL !== 'off' ? {connected: true, email: 'alex.morgan@example.com', via: 'truto'} : {connected: false, via: 'truto'})
    : gmailNow(keychain, true)));
  ipcMain.handle('gmailConnect', async () => {
    const answer = await trackFlow('gmail', 'truto', attempt => connectGmail({run, openExternal, post, step: attempt.step})).catch(() => ({ok: false, code: 'failed'}));
    appLog('connections', 'Gmail connected through Truto', {ok: !!answer.ok, code: answer.code || ''});   // never the address, the tenant or the account id
    if (answer.ok) featureUsed('gmail');
    if (answer.ok && cloud() && github) github.updateRepo(storage).catch(error => appLog('connections', 'Gmail not sent to GitHub', {error: error.message}));
    return answer;
  });
  ipcMain.handle('gmailConnectCancel', () => { cancelTruto(); return {ok: true}; });
  // Test (owner, 12 Dec 2026): the engine reads the address, then one page of the last 7 days' mail; the window gets a count and a code, never a message.
  ipcMain.handle('gmailTest', async () => {
    if (DEMO) return {ok: true, email: 'alex.morgan@example.com', recent: 12, more: false};
    const {code, stdout} = await run(['src.sources.gmail_truto', 'test']);
    const answer = answerOf(stdout);
    appLog('connections', 'Gmail tested', {via: 'truto', ok: !!answer?.ok, code: answer?.code || ''});   // never the address or a message
    return code === 0 && answer?.ok ? {ok: true, email: answer.email, recent: Number(answer.recent) || 0, more: answer.more === true} : {ok: false, code: answer?.code || 'failed'};
  });
  ipcMain.handle('gmailDisconnect', async () => {
    await forgetMailPush();   // first: with the connection gone, the site could no longer stop Google's messages (lib/mail-push.js); a refused Disconnect registers again by itself
    const {code, stdout} = await run(['src.sources.gmail_truto', 'forget']);
    const answer = answerOf(stdout);
    // Removed from the repo too once Truto ended it. Unlike the app password, a copy left in the repo reads nothing: Truto's connection is gone, so the
    // relay refuses it; a failed removal is logged and Disconnect still says done.
    // github: true when removed there, false when there was nothing to remove or the removal failed (logged).
    const inRepo = code === 0 && answer?.ok && cloud() && github ? await github.removeRepoSecrets(storage, Object.keys(TRUTO_REPO_SECRETS))
      .then(Boolean, error => { appLog('connections', 'Gmail secrets not removed from GitHub', {error: error.message}); return false; }) : false;
    // Our servers forget it at once too (Gmail on Always on, lib/hosted-gmail.js): with no connection here, sync removes the sealed copy there.
    if (code === 0 && answer?.ok) await hostedGmail.sync(storage, {readItem: keychain, runEngine: args => pipeline.run(storage, args)}).catch(error => appLog('connections', 'Gmail not removed from our servers', {error: error.message}));
    appLog('connections', 'Gmail disconnected', {from: 'settings', via: 'truto', code, ok: !!answer?.ok, github: inRepo});
    return code === 0 && answer?.ok ? {ok: true, github: inRepo} : {ok: false, code: answer?.code || 'failed'};
  });
}
