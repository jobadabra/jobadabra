// Jobs' "Apply to jobs" dialog (owner, 28 Oct 2026 rework of #2317): how many jobs, how Jobadabra applies (Settings → Apply's own cards), "Apply to N jobs".
// A card pick is this batch's mode only (Settings → Apply never changes from it); the dialog opens on the last batch's pick (Standard the first time), apart from Settings → Apply and a
// single job's Apply (owner, 3 Dec 2026). A mode not built yet is a disabled "Coming soon" card. Pure parts: renderer/apply-dialog-model.js.
// Guard: test/unit/renderer/apply-dialog-mode.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {browserForApply} from './apply-browser.js';
import {offerBrowser} from './browser-progress.js';
import {el} from '../components.js';
import {$, message} from './core.js';
import {drawResult} from './apply-result.js';
import {resultView} from '../apply-result-model.js';
import {applyButtonLabel, applyDialogOutcome, applyDialogPick, applyDialogStart, confirmBeforeStart, createApplyStartGate, mergeHeld, openingMode, rememberPick} from '../apply-dialog-model.js';
import {askFullAutomation, modeCards} from './apply-settings.js';
import {offerOn} from '../tailor-offer.js';
import {wireRowApply} from './jobs-apply-row.js';
import {runCheck, wireApplyCheck} from './apply-check.js';
import {sayRefused, toastMessage} from './startup.js';

const gate = createApplyStartGate();
let settings = {};   // the saved settings the dialog opened on
let picked = '', confirmedAt = '', linkedinAt = '';   // the card shown in THIS dialog (it opens on the last batch's pick) and, for Full automation, the confirmation given for it in this open (and its LinkedIn yes)
let saving = false;   // a pick is being confirmed
let batchFinished = false;
let chosen = null;   // the codes ticked in the Jobs list's Select mode (owner, 7 Dec 2026), or null for "your best N matches"
// Why (7 Nov 2026, #3424; 8 Nov 2026, owner; [ad] try 3): each attempted job is one row (its title opens it) with one status chip; the words and counts come from renderer/apply-result-model.js.

// The cards and the button from the saved settings; while a batch starts, the cards are off and the button stays "Starting…" (typing in the count changes nothing).
function draw() {
  $('apply-mode-cards').replaceChildren(modeCards(picked, pick, {busy: saving || gate.isStarting()}));
  $('apply-tailor').disabled = gate.isStarting();
  if (gate.isStarting()) return;
  const go = $('apply-go');
  go.textContent = applyButtonLabel(chosen ? chosen.length : $('apply-n').value);
  go.hidden = batchFinished;
}

// Shows a batch's result (a resultView of the app's answer), or clears it for no outcomes; `result` is what pilot.apply answered.
function showOutcomes(result, openJob) {
  const view = resultView(result);
  $('apply-dialog').classList.toggle('apply-result', view.rows.length > 0);   // Why (8 Nov 2026, owner: "bad UI"; [ad] try 3): one state at a time: while the results show, the form (count, modes, Apply) is hidden; the CSS for it is in apply-result.css
  drawResult({summary: $('apply-summary'), counts: $('apply-counts'), hint: $('apply-hint'), list: $('apply-outcomes')}, view, job => { $('apply-dialog').close(); openJob(job, 'application'); });   // the title is a link that opens the job, as in the Jobs list
  message('apply-message', view.note?.text || '', view.note?.tone === 'error' ? 'error' : undefined);
  const again = $('apply-again');
  if (again) again.hidden = !view.rows.length || batchFinished;
}

async function pick(mode) {
  if (saving || gate.isStarting()) return;
  saving = true;
  draw();
  try {
    const result = await applyDialogPick({mode, settings, confirm: askFullAutomation});
    if (result.ok) ({mode: picked, autoConfirmedAt: confirmedAt, linkedinConfirmedAt: linkedinAt} = result);
  } finally {
    saving = false;
    draw();
  }
}

/** Wires the dialog once; startedApplying(): the Jobs list reads marked jobs; openJob: the Jobs page's drawer opener, injected to keep this dialog out of page dependency cycles. */
export function wireApplyDialog({startedApplying, openJob}) {
  wireRowApply({startedApplying, confirm: askFullAutomation, toastMessage, sayRefused});   // a Jobs row's ⋯ menu pick asks the same confirmation as this dialog
  // codes: the jobs ticked in Select mode, or null: the best N matches with their count field. The same dialog either way (mode cards, confirmation, results).
  const openDialog = async (codes = null) => {
    chosen = codes?.length ? codes : null;
    $('apply-intro').hidden = $('apply-n-row').hidden = !!chosen;   // the ticked jobs say how many: no count to type (owner, 7 Dec 2026: "take as many decisions as possible for the user")
    $('apply-picked-intro').hidden = !chosen;
    if (chosen) $('apply-picked-intro').textContent = t('pagesJobsPick.applyIntro', {count: chosen.length});
    message('apply-message', '');
    settings = (await window.pilot.state().catch(() => null))?.settings || {};
    picked = openingMode(); confirmedAt = ''; linkedinAt = '';   // Why (owner, 3 Dec 2026: "We just need to preselect tha latest batch mode used"; replaces the 7 Nov "the one in settings"): every open starts on the last batch's pick, with no confirmation of its own yet
    batchFinished = false;
    $('apply-tailor').checked = offerOn(settings);   // "Tailor each CV first": ticked unless the person turned the offer off (Settings → Apply); a change here is this batch's only
    showOutcomes(null, openJob);
    draw();
    $('apply-dialog').showModal();
  };
  $('apply-open').addEventListener('click', () => openDialog());
  document.addEventListener('apply-picked', event => openDialog(event.detail));   // Apply to jobs… in the Jobs list's Select bar (pages/jobs-pick.js)
  $('apply-n').addEventListener('input', draw);
  const again = Object.assign(el('button', 'primary', 'Change and try again'), {type: 'button', id: 'apply-again', hidden: true});   // the result state's way back to the form
  again.addEventListener('click', () => { message('apply-message', ''); batchFinished = false; showOutcomes(null, openJob); draw(); });
  $('apply-go').before(again);
  wireApplyCheck();
  // Long job titles wrap in the status line; the action buttons keep their short labels.
  window.pilot.onApplyProgress(text => { if (gate.isStarting()) $('apply-start-status').textContent = text; });
  $('apply-go').addEventListener('click', async event => {
    event.preventDefault();
    if (!chosen && !$('apply-n').reportValidity()) return;   // 1–10 whole jobs (the field's own min/max/step), said by the field itself
    const n = chosen ? chosen.length : Number($('apply-n').value), go = $('apply-go');
    // A remembered Full automation pick still asks its confirmation, in this open, before anything starts (the stamp belongs to this batch only).
    const ready = await confirmBeforeStart({mode: picked, autoConfirmedAt: confirmedAt, linkedinConfirmedAt: linkedinAt, settings, confirm: askFullAutomation});
    if (!ready.ok) return;
    ({autoConfirmedAt: confirmedAt, linkedinConfirmedAt: linkedinAt} = ready);
    await gate.run(async () => {
      if (!await browserForApply(picked)) return;   // the missing browser is downloaded in its pop-up, then this batch starts by itself (14 Dec 2026)
      // Feedback at once: picking the jobs reads Notion and checks each posting is still open (a few seconds). This window is the batch's only question:
      // its pick goes with Start, so the first-Apply dialog never opens over it (lib/apply-choice-gate.js ASKED_IN_ITS_WINDOW).
      Object.assign(go, {disabled: true, textContent: t('pagesCommon.starting')});
      go.classList.add('busy');
      showOutcomes(null, openJob);
      $('apply-start-banner').hidden = false;
      $('apply-start-status').textContent = t('pagesJobs.choosing');
      $('apply-progress').hidden = false;   // the banner's progress bar stays below the action buttons
      draw();
      try {
        // Why (7 Nov 2026, owner, fa: "the practice should go first ... and letting him confirm one more time"; 14 Nov 2026, plan 4b-1): a Full automation batch, with its LinkedIn yes, is held by the app; its check and the person's answer to the split (apply-check.js) are what it returns; 3 Dec 2026 (owner): the shown pick always goes with Start, so the first-Apply step never opens over this window; 7 Dec 2026 (owner): a dialog opened from the Select bar carries its ticked jobs; 13 Dec 2026 (owner, "Start ticked"): "Tailor each CV first" goes with it.
        const result = await applyDialogStart({count: n, jobCodes: chosen, tailorFirst: $('apply-tailor').checked, pick: picked, autoConfirmedAt: confirmedAt, linkedinConfirmedAt: linkedinAt, start: options => window.pilot.apply(options).then(answer => (answer?.check ? runCheck(answer.check).then(answered => mergeHeld(answer, answered)) : answer))});
        if (result.ok || result.outcomes?.length) { rememberPick(picked); await Promise.resolve(startedApplying()).catch(() => {}); }   // the next open starts on this pick; a prepared row may leave New even when it never queued: refresh before leaving an Inspect action in the dialog
        if (result.needsExtension || result.cancelled) { $('apply-dialog').close(); return; }   // the install dialog opens (extension-needed.js), or the person cancelled
        if (result.ok && result.extensionNote) toastMessage(t('pagesFinalCopy.olderExtension'), result.extensionNote, {view: 'settings'}, 'warn');
        // Why (2026-10-28, owner screenshot): the green "queued" line kept the dialog open with nothing left to do; a toast says it and the dialog closes (a click on it opens Sessions).
        const outcome = applyDialogOutcome(result);
        if (!outcome.close) offerBrowser($('apply-browser'), outcome.browserOffer);
        if (outcome.close) { const {title, body, target, tone} = outcome.toast; toastMessage(title, body, target, tone); $('apply-dialog').close(); return; }
        if (!outcome.outcomes?.length) { message('apply-message', outcome.error, 'error'); return; }   // refused with no job rows: its words (the guard start-refusals reads this)
        batchFinished = !!result.ok;   // before showOutcomes: it hides "Change and try again" for a batch that started something
        showOutcomes(result, openJob);   // Why (7 Nov 2026, #3424; 8 Nov 2026, owner; [ad] try 3): a partial batch stays listed as one row per job (the title opens it) with counts above, and a duplicate batch is blocked from the finished dialog: no "Change and try again" after jobs started.
      } catch (error) {   // the call itself failed (e.g. the app updated while open): say so, the button comes back below
        message('apply-message', t('pagesDynamicJobs.m215', {"message": error.message}), 'error');
      } finally {
        go.disabled = false;
        go.classList.remove('busy');
        $('apply-progress').hidden = true;
        $('apply-start-banner').hidden = true;
      }
    });
    settings = (await window.pilot.state().catch(() => null))?.settings || settings;   // a first-Apply choice made meanwhile
    draw();
  });
}
