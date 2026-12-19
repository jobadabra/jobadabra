// Jobs' "Apply to jobs" dialog (owner, 28 Oct 2026 rework of #2317): how many jobs, how Jobadabra applies (Settings → Apply's own cards), "Apply to N jobs".
// A card pick is this batch's mode only (Settings → Apply never changes from it); the dialog opens on the last batch's pick (Standard the first time), apart from Settings → Apply and a
// single job's Apply (owner, 3 Dec 2026). A mode not built yet is a disabled "Coming soon" card. Pure parts: renderer/apply-dialog-model.js.
// Guard: test/unit/renderer/apply-dialog-mode.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {browserForApply} from './apply-browser.js';
import {offerBrowser} from './browser-progress.js';
import {el} from '../components.js';
import {reviewList} from '../page-parts.js';
import {$, message} from './core.js';
import {drawResult} from './apply-result.js';
import {resultView} from '../apply-result-model.js';
import {heldForCheck} from '../batch-card.js';
import {doneOf} from '../activity-batch.js';
import {applyButtonLabel, applyDialogOutcome, applyDialogPick, applyDialogStart, confirmBeforeStart, createApplyStartGate, mergeHeld, openingMode, rememberPick, rememberBatch, batchDefaults} from '../apply-dialog-model.js';
import {askFullAutomation, modeCards} from './apply-settings.js';
import {offerOn} from '../tailor-offer.js';
import {wireRowApply} from './jobs-apply-row.js';
import {runCheck, wireApplyCheck} from './apply-check.js';
import {openTarget, sayRefused, toastMessage} from './startup.js';
import {shared} from './shared.js';

const gate = createApplyStartGate();
let settings = {};   // the saved settings the dialog opened on
let picked = '', confirmedAt = '', linkedinAt = '';   // the card shown in THIS dialog (it opens on the last batch's pick) and, for Full automation, the confirmation given for it in this open (and its LinkedIn yes)
let saving = false;   // a pick is being confirmed
let batchFinished = false;
let chosen = null;   // the codes ticked in the Jobs list's Select mode (owner, 7 Dec 2026), or null for "your best N matches"
// Why (7 Nov 2026, #3424; 8 Nov 2026, owner; [ad] try 3): each attempted job is one row (its title opens it) with one status chip; the words and counts come from renderer/apply-result-model.js.

// The cards and the button from the saved settings. The launch stays disabled while its acknowledgement is pending.
function draw() {
  const starting = gate.isStarting();
  $('apply-mode-cards').replaceChildren(modeCards(picked, pick, {busy: saving || starting}));
  $('apply-tailor').disabled = $('apply-n').disabled = starting;
  const go = $('apply-go');
  go.disabled = saving || starting;
  go.textContent = applyButtonLabel(chosen ? chosen.length : $('apply-n').value);
  go.hidden = batchFinished;
}

// Shows a batch's result (a resultView of the app's answer), or clears it for no outcomes; `result` is what pilot.apply answered.
let held = null;   // a Full automation batch the app holds for the person's check, until the card's Open
// A finished batch: a toast when every job started; else the dialog opens again on its rows (what started, what was left out and why) or its reason. Was the end of Start.
function finish(result, openJob) {
  const dialog = $('apply-dialog');
  if (result.needsExtension || result.cancelled) { dialog.close(); return; }   // the install dialog opens (extension-needed.js), or the person cancelled
  if (result.ok && result.extensionNote) toastMessage(t('pagesFinalCopy.olderExtension'), result.extensionNote, {view: 'settings'}, 'warn');
  const outcome = applyDialogOutcome(result);
  if (outcome.close) {
    dialog.close();
    const {title, body, target, tone} = outcome.toast;
    toastMessage(title, body, target, tone);
    return;
  }
  if (!dialog.open) dialog.showModal();
  if (!outcome.outcomes?.length) { message('apply-message', outcome.error, 'error'); offerBrowser($('apply-browser'), outcome.browserOffer); return; }   // refused with no job rows: its words (the guard start-refusals reads this)
  offerBrowser($('apply-browser'), outcome.browserOffer);
  batchFinished = !!result.ok;   // before showOutcomes: it hides "Change and try again" for a batch that started something
  showOutcomes(result, openJob);   // Why (7 Nov 2026, #3424; 8 Nov 2026, owner): a partial batch stays listed as one row per job (the title opens it) with counts above
}
/** The card's Open on a held batch: the dialog shows its check (apply-check.js); the person's answer finishes it like any batch. */
async function openHeld(openJob) {
  if (!held) return;
  await gate.run(async () => {
    const answer = held;
    held = null;
    window.dispatchEvent(new CustomEvent('apply-batch', {detail: null}));
    $('apply-dialog').showModal();
    finish(mergeHeld(answer, await runCheck(answer.check)), openJob);
  });
}
function showOutcomes(result, openJob) {
  const view = resultView(result);
  $('apply-dialog').classList.toggle('apply-result', view.rows.length > 0);   // Why (8 Nov 2026, owner: "bad UI"; [ad] try 3): one state at a time: while the results show, the form (count, modes, Apply) is hidden; the CSS for it is in apply-result.css
  drawResult({summary: $('apply-summary'), counts: $('apply-counts'), note: $('apply-blocker'), left: $('apply-left'), hint: $('apply-hint'), list: $('apply-outcomes')}, view, job => { $('apply-dialog').close(); openJob(job, 'application'); },
    session => { $('apply-dialog').close(); openTarget({view: 'sessions', session}); });
  message('apply-message', view.rows.length ? '' : view.note?.text || '', view.note?.tone === 'error' ? 'error' : undefined);   // with results, the note is the summary's (apply-blocker)
  const again = $('apply-again');
  if (again) again.hidden = !view.rows.length || batchFinished;
}

// Why (18 Dec 2026, QA row 20): show the jobs the same codes will send, in the order the person selected them.
function drawChosen(codes) {
  const list = $('apply-picked-jobs');
  list.hidden = !codes;
  if (!codes) { list.replaceChildren(); return; }
  const byCode = new Map(shared.allJobs.map(job => [job.code, job]));
  const rows = codes.map(code => {
    const job = byCode.get(code);
    return {key: code, title: job?.title || t('pagesJobsPick.unavailableJob'), source: job?.company};
  });
  list.replaceChildren(reviewList(rows, {joined: true, statusAt: 'title'}));
}

async function pick(mode) {
  if (saving || gate.isStarting()) return;
  saving = true;
  draw();
  try {
    const result = await applyDialogPick({mode, settings, confirm: askFullAutomation});
    if (result.ok) {
      ({mode: picked, autoConfirmedAt: confirmedAt, linkedinConfirmedAt: linkedinAt} = result);
      rememberPick(picked);
    }
  } finally {
    saving = false;
    draw();
  }
}

/** Wires the dialog once; startedApplying(): the Jobs list reads marked jobs; openJob: the Jobs page's drawer opener, injected to keep this dialog out of page dependency cycles. */
export function wireApplyDialog({startedApplying, openJob}) {
  wireRowApply({startedApplying, confirm: askFullAutomation, toastMessage, sayRefused});   // a Jobs row's ⋯ menu pick asks the same confirmation as this dialog
  const dialog = $('apply-dialog');
  // codes: the jobs ticked in Select mode, or null: the best N matches with their count field. The same dialog either way (mode cards, confirmation, results).
  const openDialog = async (codes = null, restart = null) => {
    // Why (#4916, QA N06): an in-flight request owns the picker through acknowledgement. A held batch can wait on its card while a new picker opens.
    if (gate.isStarting() || dialog.open) return;
    const latest = (await window.pilot.state().catch(() => null))?.settings || {};
    if (gate.isStarting() || dialog.open) return;
    chosen = codes?.length ? [...codes] : null;
    $('apply-intro').hidden = $('apply-n-row').hidden = !!chosen;   // the ticked jobs say how many: no count to type (owner, 7 Dec 2026: "take as many decisions as possible for the user")
    $('apply-picked-intro').hidden = !chosen;
    if (chosen) $('apply-picked-intro').textContent = t('pagesJobsPick.applyIntro', {count: chosen.length});
    drawChosen(chosen);
    message('apply-message', '');
    settings = latest;
    picked = openingMode(); confirmedAt = ''; linkedinAt = '';   // Why (owner, 3 Dec 2026: "We just need to preselect tha latest batch mode used"; replaces the 7 Nov "the one in settings"): every open starts on the last batch's pick, with no confirmation of its own yet
    batchFinished = false;
    const defaults = batchDefaults(offerOn(settings));
    if (restart?.mode) picked = restart.mode;
    $('apply-n').value = restart?.asked ?? defaults.count;
    $('apply-tailor').checked = restart?.tailorFirst ?? defaults.tailor;
    showOutcomes(null, openJob);
    draw();
    dialog.showModal();
  };
  // "Apply to these N" while Ready to auto-apply is the only filter (pages/jobs-auto-ready.js paintApplyButton): those jobs, as Select mode's picked ones; else the best N matches.
  $('apply-open').addEventListener('click', event => openDialog(event.currentTarget.dataset.codes?.split(',').filter(Boolean) || null));
  document.addEventListener('apply-picked', event => openDialog(event.detail));   // Apply to jobs… in the Jobs list's Select bar (pages/jobs-pick.js)
  $('apply-n').addEventListener('input', () => { rememberBatch({count: Number($('apply-n').value)}); draw(); });
  $('apply-tailor').addEventListener('change', () => rememberBatch({tailor: $('apply-tailor').checked}));
  window.addEventListener('apply-batch-restart', ({detail}) => {
    if (detail?.aiStop && detail.recovered && !detail.byYou && !$('apply-dialog').open) openDialog(detail.jobCodes, detail);
  });
  const again = Object.assign(el('button', 'primary', 'Change and try again'), {type: 'button', id: 'apply-again', hidden: true});   // the result state's way back to the form
  again.addEventListener('click', () => { message('apply-message', ''); batchFinished = false; showOutcomes(null, openJob); draw(); });
  $('apply-go').before(again);
  wireApplyCheck();
  window.addEventListener('apply-batch-open', () => openHeld(openJob));   // the batch card's Open (pages/sessions.js)
  window.addEventListener('apply-batch-again', () => openDialog());   // the card of a batch the app's quit cut off: Start again (pages/sessions.js)
  // Long job titles wrap in the status line; the action buttons keep their short labels.
  window.pilot.onApplyProgress(text => { if (gate.isStarting()) $('apply-start-status').textContent = text; });
  const startBatch = async () => {
    if (!chosen && !$('apply-n').reportValidity()) return;   // 1–10 whole jobs (the field's own min/max/step), said by the field itself
    const n = chosen ? chosen.length : Number($('apply-n').value);
    draw();
    // A remembered Full automation pick still asks its confirmation, in this open, before anything starts (the stamp belongs to this batch only).
    const ready = await confirmBeforeStart({mode: picked, autoConfirmedAt: confirmedAt, linkedinConfirmedAt: linkedinAt, settings, confirm: askFullAutomation});
    if (!ready.ok) return;
    ({autoConfirmedAt: confirmedAt, linkedinConfirmedAt: linkedinAt} = ready);
    // Why (#4807, QA N06): closing the picker before browser preparation finishes ends that Start. The picker closes before dispatch so Application
    // sessions can show background progress and Stop. The Start guard still owns the picker until the app acknowledges the batch.
    if (!await browserForApply(picked) || !dialog.open) return;
    if (shared.applyBatch?.state === 'preparing') { message('apply-message', t('pagesApplyBatch.alreadyPreparing', {count: shared.applyBatch.asked}), ''); return; }   // one batch at a time: its own words, said plainly (not an error; review of #4805)
    const tailorFirst = $('apply-tailor').checked;
    rememberBatch({mode: picked, count: chosen ? undefined : n, tailor: tailorFirst});
    dialog.close();
    // The "Preparing … in the background" toast comes when the app has begun the batch (pages/batch-dock.js); a refusal comes back as its own words instead (review of #4805).
    let result;
    try {
      // Why (7 Nov 2026, owner, fa: "the practice should go first ... and letting him confirm one more time"; 14 Nov 2026, plan 4b-1): a Full automation batch, with its LinkedIn yes, is held by the app; its check and the person's answer to the split (apply-check.js) come back as `check`.
      result = await applyDialogStart({count: n, jobCodes: chosen, tailorFirst, pick: picked, autoConfirmedAt: confirmedAt, linkedinConfirmedAt: linkedinAt, start: options => window.pilot.apply(options)});   // {cancelled}: the person's own Not now, quiet below
    } catch (error) {   // the call itself failed (e.g. the app updated while open): said in a toast
      toastMessage(t('pagesDynamicJobs.m215', {"message": error.message}), '', {view: 'jobs'}, 'warn');
      return;
    }
    if (result.cancelled) return;   // the person's own Not now in the first-Apply choice: quiet, no "Try again" (guards/safety/apply-choice-gate)
    if (result.ok || result.outcomes?.length || result.check) { await Promise.resolve(startedApplying()).catch(() => {}); }   // the next open starts on this pick
    if (result.stopped) return;   // Stop, or the AI: its card says so
    if (result.error && !result.outcomes?.length && !result.check) { finish(result, openJob); return; }   // refused before any job: the dialog opens again on its .error
    if (result.check) { held = result; window.dispatchEvent(new CustomEvent('apply-batch', {detail: heldForCheck(shared.applyBatch, result)})); return; }   // the card (pages/batch-dock.js)   // needs the person: the card's Open shows the check (below)
    shared.applyBatchDone = doneOf(result, n);   // how it ended, for Recent activity's batch row (renderer/activity-batch.js)
    window.dispatchEvent(new Event('apply-batch-changed'));
    finish(result, openJob);
    settings = (await window.pilot.state().catch(() => null))?.settings || settings;   // a first-Apply choice made meanwhile
  };
  $('apply-go').addEventListener('click', async event => {
    event.preventDefault();
    if (!dialog.open || dialog.classList.contains('apply-result') || saving) return;
    await gate.run(startBatch);
    draw();
  });
}
