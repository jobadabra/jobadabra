// "Few new jobs" nudge (owner, 7 Oct 2026: "popup a dialog/button to recommend more methods if the last Search for new jobs found 0 or close"):
// after a finished jobs check with fewer than FEW new jobs (STREAK checks in a row), once per such check: a notification and
// an in-app prompt that open that run's "Few new jobs" box, a dot on Strategy, and one Telegram line at most once a week.
import {completionText} from '../i18n/completion-notices.js';
import {notificationText} from '../i18n/user-notifications.js';
import {parseDigest} from '../renderer/run-cards.js';

export const FEW = 3;
export const STREAK = 1;   // the last check (owner: "if the last Search for new jobs found 0 new or close to"); was 2 until 7 Oct 2026
export const TELEGRAM_EVERY_MS = 7 * 86400000;
const CHECKS = new Set(['search', 'today']);   // never a Re-score (kind 'rescore', or a search-kind run marked `rescore`): it looks for no jobs (13 Dec 2026: five of these pop-ups after five Re-scores)

// New jobs of a finished check: the run's own count, else its digest's "🆕 N new"; null when unknown (never counted as few).
export function freshOf(run) {
  if (Number.isFinite(run?.new)) return run.new;
  const parsed = run?.message ? parseDigest(String(run.message)) : null;
  return Number.isFinite(parsed?.fresh) ? parsed.fresh : null;
}

// {runId, counts} when the latest STREAK finished checks (newest first, failed ones skipped) each found fewer than FEW, else null.
export function streak(runs) {
  const checks = (runs || []).filter(run => CHECKS.has(run.kind) && !run.rescore && run.endedAt && run.ok !== false)
    .sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt)).slice(0, STREAK);
  if (checks.length < STREAK) return null;
  const counts = checks.map(freshOf);
  if (counts.some(count => count === null || count >= FEW)) return null;
  return {runId: checks[0].id, counts};
}

// What to do now for this streak, given what was already said: {notify, telegram} (each true at most once per streak; Telegram weekly).
export function due(found, settings = {}, now = Date.now()) {
  if (!found || settings.fewJobsNudgedFor === found.runId) return {notify: false, telegram: false};
  return {notify: true, telegram: !settings.fewJobsTelegramAt || now - settings.fewJobsTelegramAt >= TELEGRAM_EVERY_MS};
}

/** The run's own notice with the way to more jobs in place of its "Click to see what it said.": one toast says both. */
export const joined = (body, locale = 'en') => {
  const look = completionText(locale, 'look');
  return `${body.endsWith(look) ? body.slice(0, -look.length) : body}${completionText(locale, 'fewMore')}`;
};
/** Format only authored nudge copy for an explicit end-user language; source counts and run identity remain unchanged. */
export const words = (found, locale = 'en') => ({
  title: notificationText(locale, 'fewTitle'),
  body: notificationText(locale, 'fewBody', {count: found.counts[0]}),
  telegram: notificationText(locale, 'fewTelegram', {count: found.counts[0]}),
});
