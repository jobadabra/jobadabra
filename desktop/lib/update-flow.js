// Flow health of an app update ("update"): from the press of Update to the new version running, so an update that fails to download, to verify, or to take is seen without a report from the person.
// Why (21 Dec 2026, owner: "detect all bugs/failures/problems/errors on every installation"; 9 Oct 2026: Windows looped "Update to 0.6.15" → closes → 0.6.11 again, found by a person): the install ended in the app's log only.
// What counts: failed = the download was cut off, the disk is full, the computer was offline, a signature was not accepted, the time ran out, or the next start is still the old version. The quit that puts the new version in place is
// a handoff (the app is gone; only a later start can tell), and that start says ok (installed) or failed (still-old). Only a fixed code and seconds leave.
// Guard: test/unit/main/update-flow.test.js.
import {startAttempt} from './flow-health.js';

// flow-health's steps for lib/app-updates.js STEP's names of the updater's steps.
const STEP_OF = {download: 'download', unpack: 'verify', ready: 'install', restart: 'restart'};
const OFFLINE = new Set(['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'ENETUNREACH', 'ENETDOWN', 'ECONNRESET']);
const TIMEOUT = new Set(['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT']);

/** The fixed reason an install error maps to: terminated (the download was cut off or stood still), no-space, offline, signature, timeout, no-installer (nothing to install in the download), or failed. Pure. */
export function updateReason(error) {
  const code = String(error?.code || error?.cause?.code || ''), message = String(error?.message || '');
  if (error?.why === 'lost') return 'terminated';
  if (code === 'ENOSPC' || /no space left/i.test(message)) return 'no-space';
  if (OFFLINE.has(code)) return 'offline';
  if (TIMEOUT.has(code) || /timed? ?out/i.test(message)) return 'timeout';
  if (/signature|not valid|code sign|checksum/i.test(message)) return 'signature';
  if (/no app in it|not have an installer|no installer/i.test(message)) return 'no-installer';
  return 'failed';
}

/** One install: `say(key)` is lib/updater.js's onStep key, `failed(error)` ends it as a failure, `quitting()` marks the quit that puts the new version in place. Neither ever throws. */
export function trackUpdate(route) {
  const attempt = startAttempt('update', route);
  attempt.step('check');
  return {
    say: key => attempt.step(STEP_OF[key] || ''),
    failed: error => attempt.end('failed', updateReason(error)),
    stopped: () => attempt.end('cancelled'),
    quitting: () => { attempt.step('restart'); attempt.end('handoff'); },
  };
}

/** At the next start after `tried` ({to, from}) was started: the new version running is ok (installed), the old one still running is failed (still-old). Told once by the caller. */
export function installedAtStart(tried, current) {
  const attempt = startAttempt('update', 'next-start');
  attempt.step('restart');
  if (current === tried?.from) attempt.end('failed', 'still-old');
  else attempt.end('ok', 'installed');
}
