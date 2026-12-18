// Jobs list selection (owner, 4 Dec 2026: "Build list selection now"; rework 7 Dec 2026: "The checkboxes should not appear by default. There should be a mode
// that turns into selection mode. And once selected, there should be 2 actions"; asked via AskUserQuestion: "Select button"): the Select button beside
// List/Board turns the mode on; then each row shows a box and the shared sticky bar (.foldbar) under the list reads "Selected: N · Tailor CV + cover letter ·
// Apply to selected jobs… · Cancel". Tailor runs the tracked Tailor task on exactly those jobs (lib/kit-handlers.js tailorTop(count, codes)); Apply opens the Apply to
// jobs dialog for exactly those jobs (pages/jobs-apply.js, through the 'apply-picked' event). Rules: renderer/job-pick.js. Guard: test/unit/renderer/jobs-pick.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {MAX_PICK, pickable, togglePick} from '../job-pick.js';
import {$} from './core.js';
import {jobsState} from './jobs-state.js';

let selecting = false;   // the mode the Select button turns on; the boxes show only in it
let picked = [];         // the codes ticked, in order
let wired = false;

/** job: a row's job; redraw: the list's renderJobs. -> the row's box (a label holding a checkbox) while selecting, else null (and for a job that cannot be tailored). */
export function pickBox(job, redraw) {
  if (!selecting || !pickable(job)) return null;
  const box = Object.assign(el('input'), {type: 'checkbox', checked: picked.includes(job.code)});
  box.setAttribute('aria-label', t('pagesJobsPick.pickJob', {title: job.title || '', company: job.company || ''}));
  box.disabled = !box.checked && picked.length >= MAX_PICK;
  if (box.disabled) box.title = t('pagesJobsPick.atMost', {count: MAX_PICK});
  box.addEventListener('change', () => { picked = togglePick(picked, job.code); redraw(); });
  const label = el('label', 'job-pick');
  label.append(box);
  return label;
}

// Leaves the mode: the boxes and the bar go, the list as before.
function leave(redraw) { selecting = false; picked = []; redraw(); }

/** The Select button and the bar under the list, after each draw of the list. redraw: renderJobs; toast: startup.js toastMessage, passed in by jobs-render.js
 * as importing a page from here makes an import cycle. Board view has no rows to tick: the button hides and the mode ends there. */
export function paintPickBar(redraw, toast) {
  const select = $('jobs-select'), bar = $('jobs-pick-bar');
  if (!wired) {   // once: the button lives in the page's markup
    wired = true;
    select.addEventListener('click', () => (selecting ? leave(redraw) : (selecting = true, redraw())));
    // Esc leaves Select mode like Cancel; an open dialog or a field being typed in keeps its own Esc.
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !selecting || event.defaultPrevented || document.querySelector('dialog[open]') || document.getElementById('job-drawer-layer')?.hidden === false || event.target?.closest?.('input:not([type=checkbox]), textarea, select, [contenteditable]')) return;
      leave(redraw);
    });
  }
  if (jobsState.mode === 'board') { selecting = false; picked = []; }
  select.hidden = jobsState.mode === 'board';
  select.setAttribute('aria-pressed', String(selecting));
  $('jobs-body').classList.toggle('is-picking', selecting);
  bar.hidden = !selecting;
  if (!selecting) return;
  const none = !picked.length;
  const tailor = Object.assign(el('button', 'primary', t('pagesJobsPick.tailor')), {type: 'button', id: 'jobs-pick-tailor', disabled: none});
  tailor.addEventListener('click', () => tailorPicked(tailor, redraw, toast));
  const apply = Object.assign(el('button', 'secondary', t('pagesJobsPick.apply')), {type: 'button', id: 'jobs-pick-apply', disabled: none});
  apply.addEventListener('click', () => { const codes = [...picked]; leave(redraw); document.dispatchEvent(new CustomEvent('apply-picked', {detail: codes})); });
  const cancel = Object.assign(el('button', 'secondary', t('pagesJobsPick.cancel')), {type: 'button', id: 'jobs-pick-cancel'});
  cancel.addEventListener('click', () => leave(redraw));
  bar.replaceChildren(el('b', '', none ? t('pagesJobsPick.tickSome') : t('pagesJobsPick.selected', {count: picked.length})), tailor, apply, cancel);
}

// Tailor for selected: started like Tailor top N (a tracked task: its log lines draw Recent activity); a refusal (Notion, allowance) says why, the selection kept for a retry.
async function tailorPicked(button, redraw, toast) {
  const codes = [...picked];
  button.disabled = true;
  const result = await window.pilot.tailorTop(codes.length, codes).catch(error => ({text: `⚠️ ${error.message}`}));
  if (result?.started) {
    toast(t('pagesJobsPick.started'), t('pagesJobsPick.startedBody', {count: codes.length}), {activity: true}, 'info');
    leave(redraw);
    return;
  }
  button.disabled = false;
  toast(t('pagesJobsPick.notStarted'), String(result?.text || result?.error || '').replace(/^⚠️\s*/, ''), {activity: true}, 'warn');
}
