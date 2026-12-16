// A Jobs row's stored apply check, read back from its record (apply_readiness): pure, so the window, the main side and the one Apply rule (open-to-apply.js) share it.
// Moved from lib/apply-readiness.js (17 Dec 2026, B1: the Apply picker took a posting its check had found closed), which still owns writing the check.
import {readsQuestions} from './apply-triage-mode.js';

// 2 (13 Dec 2026): a form's menus, Yes/No pairs and options are in its questions; a version 1 check of a form never saw them.
export const VERSION = 2;

/** The stored text back to {at, posted, read}, or null when it is empty or not ours. Pure. */
export function unpack(text) {
  try {
    const found = JSON.parse(String(text || ''));
    if (!found?.read || typeof found.read !== 'object') return null;
    // Why (13 Dec 2026): a version 1 check of a form promised "can be applied automatically" without its menus, so it is checked again; its other answers (an account, a check, no form) still hold.
    return found.v === VERSION || (found.v === 1 && !readsQuestions(found.read)) ? {at: String(found.at || ''), posted: String(found.posted || ''), read: found.read} : null;
  } catch { return null; }
}

/** Still the same posting the check was made for (its posting date). TODO(AI): a posting closed then reopened with the same date is not detected (7 Nov 2026). Pure. */
export const isFresh = (entry, job) => !!entry && entry.posted === String(job?.posted_at || '');

/**
 * A Jobs list row's stored check as a read ({...read, stored: true}), or null when it has none, it is not ours, or it was made for another posting. Takes the row ({apply_readiness, posted_at}). Pure.
 * Why (13 Nov 2026, owner: "Fix it in this PR"): the window kept its checks only in memory, so a restart put every checked row back to "Not checked" and hid "Account needed".
 */
export function rowCheck(job) {
  const entry = unpack(job?.apply_readiness);
  return isFresh(entry, job) ? {...entry.read, stored: true} : null;
}
