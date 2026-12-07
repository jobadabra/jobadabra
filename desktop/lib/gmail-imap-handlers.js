// Gmail read with an app password, the app's side (owner, 8 Dec 2026: "IMAP + app password (Recommended)"; plan docs/superpowers/plans/2026-12-08-gmail-imap.md 2/4).
// The engine owns the two secret-store items (src/sources/gmail_imap.py KEYCHAIN, `check --save`, `forget`); here: Settings → Gmail's state, its Test and save, and Disconnect.
// The app password goes from the app to the engine on stdin, never in the engine's command line, the environment, a log or the store; the engine saves it
// through src/secret_store.py like every other secret. Guard: test/unit/main/gmail-imap-handlers.test.js.
import {execFileSync} from 'node:child_process';
import {read} from './keychain.js';

export const GMAIL_KEYCHAIN = {GMAIL_ADDRESS: 'jobadabra.gmail.address', GMAIL_APP_PASSWORD: 'jobadabra.gmail.app-password'};
const keychain = service => read(service, {exec: execFileSync}) || '';   // a test run or a twin reads none of the owner's (lib/keychain.js)

/** {connected, email} from the secret store alone, no sign-in: connected when both items are kept. `readItem(service)` defaults to this computer's store. */
export function gmailState(readItem = keychain) {
  const email = readItem(GMAIL_KEYCHAIN.GMAIL_ADDRESS), password = readItem(GMAIL_KEYCHAIN.GMAIL_APP_PASSWORD);
  return email && password ? {connected: true, email} : {connected: false};
}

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

/** The IPC of Settings → Gmail (registered by lib/apply-handlers.js beside Google's): gmailStatus, gmailConnect, gmailDisconnect. */
export function registerGmailHandlers({DEMO, ipcMain, pipeline, storage, appLog}) {
  const run = (args, input) => pipeline.run(storage, args, () => {}, {}, {onChild: child => { child.stdin.on('error', () => {}); child.stdin.end(input); }});
  // Demo mode: never this computer's store (the reference screenshots). The demo account has Gmail connected, as it had through the Google
  // sign-in, so Focus and Suggestions draw as before; JOBADABRA_DEMO_GMAIL=off shows the card not connected.
  // gmailConnect and gmailDisconnect are answered by demo mode's guard before they get here (lib/demo.js BLOCKED).
  ipcMain.handle('gmailStatus', () => (DEMO ? (process.env.JOBADABRA_DEMO_GMAIL !== 'off' ? {connected: true, email: 'alex.morgan@example.com'} : {connected: false}) : gmailState()));
  ipcMain.handle('gmailConnect', async (_event, given = {}) => {
    const answer = await gmailConnect(given, run).catch(() => null);
    appLog('connections', 'Gmail app password tested', {ok: !!answer?.ok, code: answer?.code || ''});   // never the address's password, never Gmail's text
    return answer || {ok: false, code: 'failed'};
  });
  ipcMain.handle('gmailDisconnect', async () => {
    const {code, stdout} = await pipeline.run(storage, ['src.sources.gmail_imap', 'forget']);
    appLog('connections', 'Gmail disconnected', {from: 'settings', code});
    return code === 0 && answerOf(stdout)?.ok ? {ok: true} : {ok: false, code: 'failed'};
  });
}
