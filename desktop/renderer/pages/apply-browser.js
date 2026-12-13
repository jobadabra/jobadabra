// The pop-up an Apply press opens when its mode needs Jobadabra's browser and it is not downloaded: it downloads it with its progress, then that same Apply goes on by itself.
// Invariants: every Apply press in a hidden-browser mode asks here before anything is drafted (a Jobs row, its ⋯ menu, the Apply to jobs dialog); Cancel, Escape and a failed download the person leaves start nothing.
// Why (14 Dec 2026, a person's feedback on 0.9.52: "Pressing the Apply automatically button fails to start"): the press was refused for the missing browser in a pop-up with no reason; with a reason and
// a Download it still had to be pressed again after the download. Guard: test/unit/renderer/apply-browser.test.js.
import {modeRunner} from '../apply-settings-model.js';
import {t} from '../../i18n/index.js';
import {browserPress, leaveBrowser, needBrowser} from './browser-progress.js';
import {$, show} from './core.js';

let wiredTo = null;   // the dialog whose buttons were wired: once per window
let waiting = false;  // the pop-up is open for a press that waits

// While it downloads there is one button, Cancel; a failed download has Try again beside Not now (the form check's rule: owner, 13 Dec 2026).
function paint() {
  const failed = browserPress.now() === 'start';
  show($('apply-needs-again'), failed);
  $('apply-needs-no').textContent = failed ? t('screenCommon.notNow') : t('pagesCommon.cancel');
}

// Not now, Cancel and Escape: the download stops and the press that waited starts nothing.
const leave = () => { if (browserPress.now() === 'start') leaveBrowser(); else browserPress.press(); };

function wire(dialog) {
  if (wiredTo === dialog) return;
  wiredTo = dialog;
  $('apply-needs-no').addEventListener('click', leave);
  $('apply-needs-again').addEventListener('click', () => browserPress.press());
  dialog.addEventListener('cancel', event => { event.preventDefault(); leave(); });
  document.addEventListener('browser-progress', () => { if (waiting) paint(); });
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
