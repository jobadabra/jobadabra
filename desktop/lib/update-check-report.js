// What the app's look for a newer version found or why it failed, so "not offered" and "offered, not pressed" can be told apart (flow "update-check"; the app log too).
// Why (31 Dec 2026, a Windows computer still on 0.9.119): the check's failures were silent and a found offer was not reported, so nothing showed whether the offer had reached it.
// Only fixed words leave, under the Technical reports switch (lib/flow-health.js): never an address, a path or an error's text. Guard: test/unit/main/update-check-report.test.js.
import {NO_ATTEMPT, startAttempt} from './flow-health.js';

export const FAILED_EVERY_MS = 24 * 3600_000;   // one report a day: the check runs every 5 minutes
export const LOGGED_EVERY_MS = 3600_000;   // the app log: once an hour, or at once when the reason changes
const NO_NETWORK = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ENETDOWN']);
const UNREACHED = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ESOCKETTIMEDOUT', 'EPIPE', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET']);

/** A failed check's fixed reason: offline (no network: not a failure), unreachable (no connection to the server), signature (its certificate was not accepted), server (it answered an error). Pure. */
export function checkReason(error) {
  const code = String(error?.cause?.code || error?.code || '');
  if (NO_NETWORK.has(code)) return 'offline';
  if (/CERT|^ERR_TLS|UNABLE_TO_|SELF_SIGNED/.test(code)) return 'signature';
  if (UNREACHED.has(code) || error?.name === 'TimeoutError' || /fetch failed/i.test(String(error?.message || ''))) return 'unreachable';
  return 'server';
}

// Only inside the app: under plain node, importing 'electron' downloads its binary, which turned on window tests mid-run on Windows CI (#5553).
const electronOnline = async () => {
  try { return !process.versions.electron || (await import('electron')).net?.isOnline?.() !== false; } catch { return true; }
};

/** -> {found(version), failed(errorOrReason)}; neither ever throws. `online()`: false when the computer has no network. */
export function createCheckReport({storage, log, route, online = electronOnline, now = Date.now}) {
  let logged = {reason: '', at: 0};
  // False while nothing is reported (reports off): the caller then marks nothing as told, so it is told once reports are on.
  const attempt = (outcome, reason) => { const one = startAttempt('update-check', route); one.step('check'); one.end(outcome, reason); return one !== NO_ATTEMPT; };
  return {
    found(version) {
      try {
        if (storage.settings().updateFoundSent === version) return;
        if (attempt('ok', 'offered')) storage.saveSettings({updateFoundSent: version});
      } catch (error) { log('update', `the found update was not reported: ${error.message}`); }
    },
    async failed(what) {
      try {
        let reason = typeof what === 'string' ? what : checkReason(what);
        // A fixed word (no-installer) was learnt from GitHub's own answer: only a thrown error can be the network's.
        if (typeof what !== 'string' && reason !== 'offline' && !await online()) reason = 'offline';
        const at = now();
        if (reason !== logged.reason || at - logged.at >= LOGGED_EVERY_MS) { logged = {reason, at}; log('update', `the check for a newer version failed: ${reason}`); }
        if (reason === 'offline' || at - (storage.settings().updateCheckFailedAt || 0) < FAILED_EVERY_MS) return;
        if (attempt('failed', reason)) storage.saveSettings({updateCheckFailedAt: at});
      } catch (error) { log('update', `the failed check was not reported: ${error.message}`); }
    },
  };
}
