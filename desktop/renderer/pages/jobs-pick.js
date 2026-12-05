// Jobs list selection (owner, 4 Dec 2026: "Build list selection now"; the Actions card "Tailor CV + cover letter for top N" moved next to the jobs):
// a box at each row's start, and while any job is picked the shared sticky bar (.foldbar) under the list: "N selected · Tailor CV + cover letter · Clear".
// Tailor runs the tracked Tailor task (banner, Recent activity, result card) on exactly those jobs: lib/kit-handlers.js tailorTop(count, codes).
// Rules: renderer/job-pick.js. Guarded by test/unit/renderer/jobs-pick.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {MAX_PICK, pickable, togglePick} from '../job-pick.js';
import {$} from './core.js';

let picked = [];   // the codes ticked, in order; kept across redraws, cleared once Tailor starts

/** job: a row's job; redraw: the list's renderJobs. -> the row's box (a label holding a checkbox), or null for a job that cannot be tailored. */
export function pickBox(job, redraw) {
  if (!pickable(job)) return null;
  const box = Object.assign(el('input'), {type: 'checkbox', checked: picked.includes(job.code)});
  box.setAttribute('aria-label', t('pagesJobsPick.pickJob', {title: job.title || '', company: job.company || ''}));
  box.disabled = !box.checked && picked.length >= MAX_PICK;
  if (box.disabled) box.title = t('pagesJobsPick.atMost', {count: MAX_PICK});
  box.addEventListener('change', () => { picked = togglePick(picked, job.code); redraw(); });
  const label = el('label', 'job-pick');
  label.append(box);
  return label;
}

/** The bar under the list, shown while any job is picked (and the list marked, so every row shows its box). redraw: renderJobs; toast: startup.js toastMessage,
 * passed in by jobs-render.js as importing a page from here makes an import cycle. */
export function paintPickBar(redraw, toast) {
  const bar = $('jobs-pick-bar');
  $('jobs-body').classList.toggle('is-picking', picked.length > 0);
  bar.hidden = !picked.length;
  if (!picked.length) return;
  const tailor = Object.assign(el('button', 'primary', t('pagesJobsPick.tailor')), {type: 'button', id: 'jobs-pick-tailor'});
  tailor.addEventListener('click', () => tailorPicked(tailor, redraw, toast));
  const clear = Object.assign(el('button', 'secondary', t('pagesJobsPick.clear')), {type: 'button', id: 'jobs-pick-clear'});
  clear.addEventListener('click', () => { picked = []; redraw(); });
  bar.replaceChildren(el('b', '', t('pagesJobsPick.selected', {count: picked.length})), tailor, clear);
}

// Tailor for selected: started like Tailor top N (a tracked task: its log lines draw Recent activity); a refusal (Notion, allowance) says why, the selection kept for a retry.
async function tailorPicked(button, redraw, toast) {
  const codes = [...picked];
  button.disabled = true;
  const result = await window.pilot.tailorTop(codes.length, codes).catch(error => ({text: `⚠️ ${error.message}`}));
  if (result?.started) {
    picked = [];
    toast(t('pagesJobsPick.started'), t('pagesJobsPick.startedBody', {count: codes.length}), {activity: true}, 'info');
    redraw();
    return;
  }
  button.disabled = false;
  toast(t('pagesJobsPick.notStarted'), String(result?.text || result?.error || '').replace(/^⚠️\s*/, ''), {activity: true}, 'warn');
}
