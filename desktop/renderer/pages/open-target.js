// A clicked notification or pop-up opens what it is about (lib/targets.js): the result of a finished task, a page, a section, a job's row.
import {clean, NO_PLACE, plan} from '../targets.js';
import {sameJob} from '../same-job.js';
import {activityText} from '../../i18n/activity-notices.js';
import {shared} from './shared.js';
import {$} from './core.js';
import {lastActivity, openActivity, renderActivity} from './activity.js';
import {openView} from './nav.js';
import {openSession} from './session-log.js';
import {claimOverlay} from '../overlay-slot.js';
import {reportStage} from '../ready-groups.js';
import {openSetting, settingsPage} from './settings.js';

const FLASH_MS = 2200;

// What a click needs from pages that themselves lead here (startup.js): handed in by app.js, so no import cycle.
let app = {sessions: () => [], openJobPanel: () => {}, toast: () => {}};
/** Gives the targets the app's open sessions, its job drawer and its toast; called once at start. */
export function wireTargets(parts) { app = parts; }

// Scroll to a job's row or Board card (its code, else its address) and flash it; the page may still be drawing, so look a few times.
export function focusJob(key, tries = 12) {
  const rows = [...document.querySelectorAll('.job-row, .board-card')];   // the list, or the Board's card
  const row = rows.find(r => r.dataset.code === key || r.dataset.url === key);
  if (row) {
    row.scrollIntoView({block: 'center', behavior: 'smooth'});
    row.classList.add('flash');
    setTimeout(() => row.classList.remove('flash'), FLASH_MS);
    return true;
  }
  if (tries > 0) setTimeout(() => focusJob(key, tries - 1), 250);
  return false;
}

// The job's drawer, its row flashed behind it when it is on screen (A192: a notice about one job opens that job, also when the list filters it out). Jobs may still be loading, and the window holds
// only the first page of them: looked for a few times, then read in full; only a full list without it says it is gone.
const named = (jobs, key) => (jobs || []).find(each => each.code === key || (each.url && sameJob(each.url, key)));
function showJob(job) { focusJob(job.code || job.url); void app.openJobPanel(job); }
/** Opens the drawer of the job with this code or address (from the window's list, else one full read of the store); says it is gone only when that full list lacks it; a failed read says nothing. */
export async function openJob(key, tries = 12) {
  const job = named(shared.allJobs, key);
  if (job) { showJob(job); return; }
  if (tries > 0 && !shared.allJobs?.length) { setTimeout(() => void openJob(key, tries - 1), 250); return; }
  const full = await window.pilot.jobs({limit: EVERY_JOB}).catch(() => null);
  const found = named(full?.jobs, key);
  if (found) showJob(found);
  else if (full?.jobs) app.toast(activityText('jobMissing'), '', NO_PLACE.done, 'info');
}
const EVERY_JOB = 100000;

// Why (31 Dec 2026, practice app: "Solve" left a job's Description tab on screen): a job's panel sits above the application's, and only going to another page closed it; on Applying it stayed in front.
const showSession = id => { claimOverlay('session'); return openSession(id); };   // closes whatever side panel is open (overlay-slot.js)

// A197: a batch of one is said before its session exists; at the click its session is the place, else (none yet) the job.
/** Opens the open session of the job with this code or address, else the job's drawer. */
export async function openJobSession(key) {
  const job = named(shared.allJobs, key), url = job?.url || key;
  const found = app.sessions().find(each => !each.outcome && each.url && sameJob(each.url, url));
  return found ? showSession(found.id) : openJob(key);
}

// The session's drawer; one that is over (sent, dismissed, gone) opens its job, never another application's drawer (A192, A193). `job`: the address the notice kept.
/** Opens session `id` when it is open (or just made); once over, the drawer of its job (`job`: the address the notice kept); with neither known, says so. */
export async function openSessionTarget(id, job = '') {
  if (app.sessions().some(each => each.id === id)) return showSession(id);
  const all = await window.pilot.sessions().catch(() => null);
  const found = all?.find(each => each.id === id);
  if (!all || (found && !found.outcome)) return showSession(id);   // one just made, not in this list yet
  const url = found?.url || job;
  if (!url) { openNeeds(); app.toast(activityText('jobMissing'), '', NO_PLACE.done, 'info'); return; }   // A217: gone with no job to open, so where the person's to-dos are
  openView('jobs');
  return openJob(url);
}

// The Ready to send tab a report points at; its jobs may have moved since: a press that may not have gone through waits in Needs you (A194).
function openReadyTab() {
  document.dispatchEvent(reportStage(app.sessions()) === 'needs' ? new CustomEvent('open-applying-stage', {detail: 'needs'}) : new Event('open-ready-tab'));
}

const openNeeds = () => document.dispatchEvent(new CustomEvent('open-applying-stage', {detail: 'needs'}));

const openTab = tab => (tab === 'needs' ? openNeeds() : openReadyTab());

// A job named from Applying is a batch of one (A197): its session first.
const jobStep = (target, key) => (clean(target).view === 'sessions' ? openJobSession(key) : openJob(key));

export function openTarget(target) {
  for (const step of plan(target)) {
    const [kind, ...rest] = step.split(':'), value = rest.join(':');
    if (kind === 'run') { shared.selectedRun = Number(value); openActivity(true); if (lastActivity) renderActivity(lastActivity); $('activity-card')?.scrollIntoView({block: 'nearest'}); }
    else if (kind === 'activity') openActivity(true);
    else if (kind === 'view') openView(value);
    else if (kind === 'tab') openTab(value);
    else if (kind === 'section') settingsPage(value);
    else if (kind === 'job') void jobStep(target, value);
    else if (kind === 'item') document.dispatchEvent(new CustomEvent('open-item', {detail: value}));   // one item of the daily message (pages/open-item.js)
    else if (kind === 'session') void openSessionTarget(value, clean(target).job);
    else if (kind === 'card') openSetting(value);   // its page, scrolled to, the card glows (.is-arrived)
    else if (kind === 'ai') document.dispatchEvent(new CustomEvent('use-ai-engine', {detail: value === 'builtin' ? 'free' : value}));   // the AI card switches, with its toast and Undo (pages/ai-engine.js)
  }
}
