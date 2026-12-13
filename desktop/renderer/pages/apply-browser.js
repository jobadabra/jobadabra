// The pop-up an Apply press opens when its mode needs Jobadabra's browser and it is not downloaded: it downloads it with its progress, then that same Apply goes on by itself.
// Invariants: every Apply press in a hidden-browser mode asks here before anything is drafted (a Jobs row, its ⋯ menu, the Apply to jobs dialog); Cancel, Escape and a failed download the person leaves start nothing.
// Why (14 Dec 2026, a person's feedback on 0.9.52: "Pressing the Apply automatically button fails to start"): the press was refused for the missing browser in a pop-up with no reason; with a reason and
// a Download it still had to be pressed again after the download. Guard: test/unit/renderer/apply-browser.test.js.
import {modeRunner} from '../apply-settings-model.js';
import {t} from '../../i18n/index.js';
import {slot} from '../popup-slot.js';
import {browserNow, browserPress, leaveBrowser, needBrowser, showBrowserProgress} from './browser-progress.js';
import {$, show} from './core.js';

let wiredTo = null;   // the dialog whose buttons were wired: once per window
let waiting = false;  // the pop-up is open for a press that waits
let resumed = false;  // the pop-up is open for a download that a quit had cut off: no press waits, so it can be hidden while it goes on

// While it downloads there is one button, Cancel; a failed download has Try again beside Not now (the form check's rule: owner, 13 Dec 2026).
function paint() {
  const failed = browserPress.now() === 'start';
  show($('apply-needs-again'), failed);
  show($('apply-needs-hide'), resumed && !failed);
  $('apply-needs-no').textContent = failed ? t('screenCommon.notNow') : t('pagesCommon.cancel');
}

// Not now, Cancel and Escape: the download stops and the press that waited starts nothing.
const leave = () => { if (browserPress.now() === 'start') { leaveBrowser(); endResumed(); } else browserPress.press(); };

// Closes the pop-up of a resumed download; what runs goes on (Settings → Apply shows it).
function endResumed() {
  if (!resumed) return;
  resumed = false;
  const box = $('apply-needs-browser');
  delete box.dataset.browserProgress; delete box.dataset.resumed; box.hidden = true;
  $('apply-needs-dialog').close();
}

function wire(dialog) {
  if (wiredTo === dialog) return;
  wiredTo = dialog;
  $('apply-needs-no').addEventListener('click', leave);
  $('apply-needs-again').addEventListener('click', () => browserPress.press());
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (resumed && browserPress.now() !== 'start') endResumed(); else leave(); });   // Escape on a resumed download hides it
  $('apply-needs-hide').addEventListener('click', endResumed);
  document.addEventListener('browser-progress', () => { if (waiting || resumed) paint(); if (resumed && ['ready', 'cancelled'].includes(browserNow()?.step)) endResumed(); });
}

/**
 * Has Jobadabra's browser there for one Apply press in `mode`. Resolves true at once when the mode runs in Chrome or the browser is there; else opens the pop-up, downloads it, and resolves true when it is
 * there or false when the person left. Never throws: with no answer from the app the press goes on, and the app itself refuses with its reason.
 */
export async function browserForApply(mode) {
  if (modeRunner(mode) !== 'background') return true;
  const dialog = $('apply-needs-dialog');
  try {
    return await needBrowser($('apply-needs-browser'), {waits: () => { wire(dialog); waiting = true; paint(); dialog.showModal(); }});
  } catch { return true; } finally { waiting = false; if (dialog?.open) dialog.close(); }
}

// -> true when there is nothing more to show: the pop-up opened, or the download ended before it could.
function openResumed() {
  if (!browserNow()?.resumed) return true;
  if (document.querySelector('dialog[open]') || !$('wizard').hidden) return false;
  const dialog = $('apply-needs-dialog'), box = $('apply-needs-browser');
  wire(dialog);
  resumed = true;
  box.dataset.browserProgress = 'short'; box.dataset.resumed = 'yes';
  showBrowserProgress();
  paint();
  dialog.showModal();
  return true;
}

/**
 * Start-up (app.js): a download that a quit had cut off has started again by itself (lib/optional-addon.js resume), and its pop-up comes back, once, over no other dialog.
 * Why (14 Dec 2026, owner: "when reopening the app, the download did not finish. It should pop up again"; on a toast instead: "pop-up at next start").
 */
export function init() {
  let seen = false;
  const look = () => { if (!seen && browserNow()?.resumed) { seen = true; slot.follow({open: openResumed}); } };
  document.addEventListener('browser-progress', look);
  look();
}
