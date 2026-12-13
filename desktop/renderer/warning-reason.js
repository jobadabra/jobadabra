// Why a finished run warned, as a kind and a count for its pop-up ("1 employer list could not be read."): read from the engine's own warning lines, never their text.
// Pure: the system notice (lib/run-history.js) and the window's pop-up (pages/activity-panel.js) word it with the same catalog (i18n/completion-notices.js why*).
// Guard: test/unit/main/one-notice-per-run.test.js.
import {AI_BUSY, isSpendingLimit, runWarningLines, stopCause} from './run-warnings.js';
import {deliveryHead} from './run-status.js';

// The lines the engine prints (src/scout_candidates.py, scout_role_search.py, scout_hiring.py, scout_run.py), first kind that has one wins.
const KINDS = [
  ['whyFreeAi', line => /\bfree-ai-(?:day|month|trial)\b/.test(line)],
  ['whyAi', line => isSpendingLimit(line) || !!stopCause(line) || AI_BUSY.test(line)],
  ['whyLists', line => /^candidate source skipped: |^Wikidata .+ skipped \(/.test(line)],
  ['whySearches', line => /^(?:role|hiring) search .*skipped: /.test(line)],
  ['whyEmployers', line => / could not be checked: | min to check; counted as unreachable/.test(line)],
];

/** -> {key, count} for the catalog, or null when the run says nothing. Invariant: no host, name or raw error leaves this function, only a fixed key and a number. */
export function warningReason(run) {
  if (!run?.ok) return null;
  if (deliveryHead(run)) return {key: 'whyDelivery', count: 1};
  const lines = runWarningLines(run);
  if (!lines.length) return null;
  for (const [key, is] of KINDS) {
    const count = lines.filter(is).length;
    if (count) return {key, count};
  }
  return {key: 'whySteps', count: lines.length};
}
