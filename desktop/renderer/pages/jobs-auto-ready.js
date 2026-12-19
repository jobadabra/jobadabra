// The jobs Full automation can apply to now, for the Jobs Show menu's "Ready to auto-apply" and its "Apply to these N" (plan 3/3, the Jobs check; owner, 19 Dec 2026).
// One rule: ready-groups.js readyGroups' `auto` group, fed as Ready to send feeds it (pages/ready-tab.js): each row's check, the Applying list and Settings → Apply's not-eligible switch.
import {readyGroups} from '../ready-groups.js';
import {shared} from './shared.js';
import {readOf} from './jobs-triage.js';
import {savedApply} from './apply-settings.js';
import {sessionList} from './sessions.js';

/** The job links Full automation can take now (a fresh check that needs nothing from the person, no application going on). */
export function autoReadyUrls(jobs = shared.allJobs || []) {
  const checks = new Map(jobs.map(job => [job.url, job.check]));   // the row's stored check, for a row the Jobs page has not drawn yet
  const groups = readyGroups(jobs, sessionList, url => readOf(url) || checks.get(url) || null, {allowIneligible: savedApply().allowIneligible});
  return new Set(groups.auto.map(({job}) => job.url));
}

/** The filters' context ({ready}), built once per draw: jobs-filters.js reads it for "Ready to auto-apply". */
export const filterContext = () => ({ready: autoReadyUrls()});

/**
 * The Jobs primary button: "Apply to these N" with the drawn rows' codes while "Ready to auto-apply" is the only filter and holds rows, else its own "Apply to top matches…".
 * pages/jobs-apply.js opens the Apply dialog on `data-codes` when set (the same dialog as Select mode's picked jobs).
 */
export function paintApplyButton(button, rows, readyOnly, words) {
  if (!button) return;
  const label = button.querySelector('span');
  if (!button.dataset.label) button.dataset.label = label?.textContent || '';
  const codes = readyOnly ? rows.map(job => job.code).filter(Boolean) : [];
  if (codes.length) button.dataset.codes = codes.join(','); else delete button.dataset.codes;
  if (label) label.textContent = codes.length ? words.these(codes.length) : button.dataset.label;
}
