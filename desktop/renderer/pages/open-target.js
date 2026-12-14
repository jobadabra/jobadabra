// A clicked notification or pop-up opens what it is about (lib/targets.js): the result of a finished task, a page, a section, a job's row.
import {plan} from '../targets.js';
import {shared} from './shared.js';
import {$} from './core.js';
import {lastActivity, openActivity, renderActivity} from './activity.js';
import {focusItems, loadFocus, mailItems} from './focus.js';
import {openJobPanel} from './job-panel.js';
import {openLogFor} from './jobs.js';
import {openView} from './nav.js';
import {whichJob} from './reassign.js';
import {openSession} from './session-log.js';
import {openSetting, settingsPage} from './settings.js';

const FLASH_MS = 2200;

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

// "See it" or "Answer" in the daily message: the box that answers a question, else the job's own page. It only opens; every answer is still the person's press.
// An item answered meanwhile is in neither: the page the link names stays open.
async function openItem(id) {
  const bare = value => String(value || '').replace(/-/g, '');
  if (id.length === 16) {
    const job = await window.pilot.itemJob(id).catch(() => null);
    if (job) openJobPanel(job);
    return;
  }
  const has = item => [item.event_id, item.page_id].some(each => bare(each) === id);
  const question = () => focusItems().find(item => ['which_job', 'details'].includes(item.kind) && has(item));
  const find = () => question() || [...focusItems(), ...mailItems()].find(has);
  if (!find()) await loadFocus();   // not read yet, or read before this e-mail came
  const asks = question(), found = find();
  if (!found) return;
  if (!asks) { if (found.job_url) openJobPanel({url: found.job_url, title: found.job, company: found.company}); return; }
  // The box its card opens, not the card: Focus draws only its top suggestions, so the card may not be on the page.
  openView('focus');
  if (asks.kind === 'which_job') whichJob(asks); else openLogFor(asks.job_url, `${asks.company || asks.via || '—'} · ${asks.job}`);
}

export function openTarget(target) {
  for (const step of plan(target)) {
    const [kind, ...rest] = step.split(':'), value = rest.join(':');
    if (kind === 'run') { shared.selectedRun = Number(value); openActivity(true); if (lastActivity) renderActivity(lastActivity); $('activity-card')?.scrollIntoView({block: 'nearest'}); }
    else if (kind === 'activity') openActivity(true);
    else if (kind === 'view') openView(value);
    else if (kind === 'tab') document.dispatchEvent(new Event('open-ready-tab'));   // Applying's Ready to send tab, as the command palette opens it (app.js)
    else if (kind === 'section') settingsPage(value);
    else if (kind === 'job') focusJob(value);
    else if (kind === 'item') openItem(value).catch(error => console.error('item not opened', error));
    else if (kind === 'session') openSession(value);
    else if (kind === 'card') openSetting(value);   // its page, scrolled to, the card glows (.is-arrived)
  }
}
