// Gmail on Always on, the Mac's side (owner, 15 Dec 2026: "Yes, ON by default"; "Build it as designed (Recommended)"; spec docs/superpowers/specs/2026-12-15-always-on-gmail-design.md).
// The switch "Read your Gmail" (Settings → Always on; on unless the person turns it off) decides whether our servers may read the person's Gmail, through Truto only:
// - sync: while Always on runs on our servers, the switch is on and Gmail is connected through Truto, the site keeps the connection sealed with the Gmail ids this Mac
//   already handled (PUT /api/hosted/gmail: ids only, never a mail). It is removed (DELETE) only on the person's word: the switch off, or a Disconnect (forget), owed until
//   the site says so. A connection this Mac merely cannot read removes nothing. Called at start, hourly, on the switch and when Gmail is disconnected.
//   Why (28 Dec 2026): a backup imported on a new Mac brings the settings but not the secret store, and the first sync there took the person's Gmail off Always on.
// - pull: the cloud run's decisions (never a mail's text) go through the Gmail check's own step on this Mac (python -m src.ai.mail_cloud apply), in a private file
//   deleted at once; the ids applied are then removed from the site. A decision not applied stays there for the next pull.
// The Truto tenant is the credential: only ever in the PUT's body; never in a log, a setting or an answer. Guard: test/unit/main/hosted-gmail.test.js.
import {unsure} from './account-move.js';
import fs from 'node:fs';
import * as hosted from './hosted-search.js';
import {trutoSecrets} from './gmail-truto.js';
import {writePrivate} from './private-file.js';
import {log as appLog} from './log.js';
import {sentEnv} from './sent-jobs.js';

const IN_FILE = 'hosted-gmail-in.json';
export const EVERY_MS = 10 * 60 * 1000;   // the inbox pull's own rhythm (lib/hosted-search.js keepFresh)
export const SYNC_MS = 60 * 60 * 1000;    // the handled ids go up hourly: an email the cloud reads again meanwhile is skipped here as already seen (a wasted read, never a twin)

/** The switch: on unless the person turned it off (owner: "ON by default"). */
export const isOn = storage => storage.settings().alwaysOnGmail?.on !== false;
/** Write the switch (Settings → Always on, ⌘K). -> {on}. */
export const setOn = (storage, on) => { storage.saveSettings({alwaysOnGmail: {...(storage.settings().alwaysOnGmail || {}), on: !!on}}); return {on: isOn(storage)}; };
// A removal the site has not confirmed yet (lib/mail-push.js keeps its own the same way).
const isOwed = storage => storage.settings().alwaysOnGmail?.owed === true;
const setOwed = (storage, owed) => { if (isOwed(storage) !== owed) storage.saveSettings({alwaysOnGmail: {...(storage.settings().alwaysOnGmail || {}), owed}}); };

const lastLine = stdout => { try { return JSON.parse(String(stdout || '').trim().split('\n').pop()); } catch { return null; } };

/**
 * Hand the site the sealed connection, or take it back. `readItem(service)` reads one secret-store item; `runEngine(args, env)` -> {code, stdout}; `call` is hosted.call.
 * -> {ok, kept: true} | {ok, removed: true} | {ok: true, missing: true} (no connection readable here and no Disconnect: the site's copy stays) | {ok: true, skipped: true} (Always on is not on: nothing is held there; turning it off deletes everything already).
 */
export async function sync(storage, {readItem, runEngine, call = hosted.call} = {}) {
  if (!hosted.state(storage).on || unsure(storage)) return {ok: true, skipped: true};
  const secrets = trutoSecrets(readItem);
  const connected = !!secrets.GMAIL_TRUTO_TENANT;
  if (!isOn(storage) || (!connected && isOwed(storage))) {
    const gone = await call(storage, '/api/hosted/gmail', {method: 'DELETE'});
    if (gone.ok) setOwed(storage, false);
    appLog('hosted', 'Gmail on our servers: removed', {why: isOn(storage) ? 'disconnected' : 'switched off', ok: !!gone.ok});
    return {...gone, removed: true};
  }
  if (!connected) return {ok: true, missing: true};
  const seen = (await runEngine(['src.ai.mail_cloud', 'seen']).then(done => lastLine(done.stdout)?.seen, () => null)) || [];
  const done = await call(storage, '/api/hosted/gmail', {method: 'PUT', body: {tenant: secrets.GMAIL_TRUTO_TENANT, account: secrets.GMAIL_TRUTO_ACCOUNT, seen}});
  if (done.ok) setOwed(storage, false);   // connected again: the new connection took the old one's place
  appLog('hosted', 'Gmail on our servers: kept', {ok: !!done.ok, seen: seen.length});   // counts only
  return {...done, kept: true};
}

/** The person disconnected Gmail: our servers forget it now, or at the next sync that reaches them (also after a restart). Nothing is owed while Always on is not on. */
export async function forget(storage, deps) {
  if (hosted.state(storage).on) setOwed(storage, true);
  return sync(storage, deps);
}

/** Apply what the cloud run decided while this Mac was off. -> {ok, applied, left}; `left`: arrived and not applied yet. One at a time: a second caller gets the first's answer. */
let pulling = null;
/** Takes the decisions our server holds and applies them here. -> {ok, applied, left}, or the site's refusal; one that fails to apply stays on the server for the next call. */
export function pull(storage, deps) {
  pulling ||= pullNow(storage, deps).finally(() => { pulling = null; });
  return pulling;
}
async function pullNow(storage, {runEngine, call = hosted.call} = {}) {
  if (!hosted.state(storage).on || !isOn(storage) || unsure(storage)) return {ok: true, applied: 0};
  const got = await call(storage, '/api/hosted/gmail/decisions');
  if (!got.ok) return got;
  const decisions = got.decisions || [];
  if (!decisions.length) return {ok: true, applied: 0};
  const file = storage.path(IN_FILE);
  let applied = [];
  try {
    writePrivate(file, JSON.stringify(decisions));
    const {code, stdout} = await runEngine(['src.ai.mail_cloud', 'apply', '--file', file], sentEnv(storage));   // a receipt is matched with what was just sent (A189)
    applied = code === 0 ? (lastLine(stdout)?.applied || []) : [];
  } catch { applied = []; } finally {
    fs.rmSync(file, {force: true});
  }
  if (applied.length) await call(storage, '/api/hosted/gmail/decisions', {method: 'DELETE', body: {ids: applied}});
  appLog('hosted', 'Gmail on our servers: decisions applied', {arrived: decisions.length, applied: applied.length});
  return {ok: true, applied: applied.length, left: decisions.length - applied.length};
}

/** At start and while the app is open: the connection and handled ids now and every SYNC_MS, the decisions now and every EVERY_MS. */
export function keepFresh(storage, deps, {every = EVERY_MS, syncEvery = SYNC_MS, setTimer = setInterval} = {}) {
  const up = () => sync(storage, deps).catch(() => {}), tick = () => pull(storage, deps).catch(() => {});
  up(); tick();
  setTimer(up, syncEvery).unref?.();
  setTimer(tick, every).unref?.();
}
