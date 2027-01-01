import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
// Interviews → the library's read from Notion (src/ai/interviews.py list, through lib/interviews.js): what the page
// shows after it. Pure, so the failure cases are tested (test/unit/renderer/interview-library.test.js): a failed read says why and
// keeps the rows already on screen (the last good copy), and is never shown as an empty table.
import {where} from './store-name.js';
/** Explain a library read failure without exposing or rewriting provider errors. */
export const libraryError = () => t('helperTail.libraryReadFailed', {where: where()});
/** No connection (an Interviews read answered offline: src/ai/interviews.py), in plain words; the Calendar says the same. */
export const offlineWords = () => t('helperTail.libraryOffline');

function ago(at) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000));
  if (!at || Number.isNaN(minutes)) return '';
  return minutes < 1 ? t('helperTail.justNow') : minutes < 60 ? t('helperTail.minutesAgo', {count: minutes}) : t('helperTail.hoursAgo', {count: Math.round(minutes / 60)});
}

// result: the list's answer ({ok, interviews, insight, insight_error} or {ok: false, error}); shown: {rows, at} on
// screen now (at: when that copy was saved, if it came from the cache). ok false: the rows stay, error says why.
export function afterLoad(result, shown = {}) {
  if (result?.ok && Array.isArray(result.interviews)) {
    return {ok: true, rows: result.interviews, insight: result.insight || null, insightError: result.insight_error || '', error: ''};
  }
  // Offline (src/ai/interviews.py says so: src/offline.py): plain words, never the engine's error text (owner, 3 Dec 2026, a screenshot of
  // "urllib.error.URLError: <urlopen error [Errno 8] …>" on Interviews).
  const offline = !!result?.offline;
  const error = offline ? offlineWords() : String(result?.error || '').trim() || libraryError();
  const rows = shown.rows || [];
  const when = shown.at ? ago(shown.at) : '';
  const copy = when ? t('helperTail.savedAgo', {when}) : t('helperTail.shownBefore');
  return {ok: false, rows, error,
    stats: !rows.length ? '' : offline ? t('helperTail.libraryOfflineStale', {when: copy}) : t('helperTail.libraryStale', {where: where(), when: copy})};
}

// What a delete did with the recordings on this computer, for the end of its message.
export function recordingSaid(done, removedWords) {
  if (done.failed) return t('pagesDynamicFocusInterviews.recordingFailed');
  if (done.kept) return t('pagesDynamicFocusInterviews.recordingKept');
  return done.removed ? removedWords : '';
}
