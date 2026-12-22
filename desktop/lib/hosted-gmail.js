// Gmail on Always on, the Mac's side (owner, 15 Dec 2026: "Yes, ON by default"; "Build it as designed (Recommended)"; spec docs/superpowers/specs/2026-12-15-always-on-gmail-design.md).
// The switch "Read your Gmail" (Settings → Always on; on unless the person turns it off) decides whether our servers may read the person's Gmail, through Truto only:
// - sync: while Always on runs on our servers, the switch is on and Gmail is connected through Truto, the site keeps the connection sealed with the Gmail ids this Mac
//   already handled (PUT /api/hosted/gmail: ids only, never a mail); otherwise it is removed at once (DELETE). Called at start, on the switch, after this Mac's mail
//   check and when Gmail is disconnected.
// - pull: the cloud run's decisions (never a mail's text) go through the Gmail check's own step on this Mac (python -m src.ai.mail_cloud apply), in a private file
//   deleted at once; the ids applied are then removed from the site. A decision not applied stays there for the next pull.
// The Truto tenant is the credential: only ever in the PUT's body; never in a log, a setting or an answer. Guard: test/unit/main/hosted-gmail.test.js.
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

const lastLine = stdout => { try { return JSON.parse(String(stdout || '').trim().split('\n').pop()); } catch { return null; } };

/**
 * Hand the site the sealed connection, or take it back. `readItem(service)` reads one secret-store item; `runEngine(args, env)` -> {code, stdout}; `call` is hosted.call.
 * -> {ok, kept: true} | {ok, removed: true} | {ok: true, skipped: true} (Always on is not on: nothing is held there; turning it off deletes everything already).
 */
export async function sync(storage, {readItem, runEngine, call = hosted.call} = {}) {
  if (!hosted.state(storage).on) return {ok: true, skipped: true};
  const secrets = trutoSecrets(readItem);
  if (!isOn(storage) || !secrets.GMAIL_TRUTO_TENANT) {
    const gone = await call(storage, '/api/hosted/gmail', {method: 'DELETE'});
    appLog('hosted', 'Gmail on our servers: removed', {why: isOn(storage) ? 'gmail not connected' : 'switched off', ok: !!gone.ok});
    return {...gone, removed: true};
  }
  const seen = (await runEngine(['src.ai.mail_cloud', 'seen']).then(done => lastLine(done.stdout)?.seen, () => null)) || [];
  const done = await call(storage, '/api/hosted/gmail', {method: 'PUT', body: {tenant: secrets.GMAIL_TRUTO_TENANT, account: secrets.GMAIL_TRUTO_ACCOUNT, seen}});
  appLog('hosted', 'Gmail on our servers: kept', {ok: !!done.ok, seen: seen.length});   // counts only
  return {...done, kept: true};
}

/** Apply what the cloud run decided while this Mac was off. -> {ok, applied}. */
export async function pull(storage, {runEngine, call = hosted.call} = {}) {
  if (!hosted.state(storage).on || !isOn(storage)) return {ok: true, applied: 0};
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
  return {ok: true, applied: applied.length};
}

/** At start and while the app is open: the connection and handled ids now and every SYNC_MS, the decisions now and every EVERY_MS. */
export function keepFresh(storage, deps, {every = EVERY_MS, syncEvery = SYNC_MS, setTimer = setInterval} = {}) {
  const up = () => sync(storage, deps).catch(() => {}), tick = () => pull(storage, deps).catch(() => {});
  up(); tick();
  setTimer(up, syncEvery).unref?.();
  setTimer(tick, every).unref?.();
}
