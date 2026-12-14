// App updates: when a newer stable release exists (lib/updater.js), the menu's foot offers it; one click downloads
// it, shows what changes first (pages/update-dialog.js), and Update now swaps the app and restarts (the quit dialog still asks if a job is running).
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {$, show} from './core.js';
import {toastMessage} from './startup.js';
import {updateLabel, updateTooltip} from '../update-label.js';
import {NO_PLACE} from '../targets.js';
import {createReadyNotice, readyToast} from '../update-ready.js';
import {askUpdate} from './update-dialog.js';

let offered = null;
let notice = null;   // the "is ready" toast, once the window can show one (tellReady)

function offer(update) {
  if (!update) return;
  offered = update;
  $('nav-update-text').textContent = updateLabel(update);
  $('nav-update').title = updateTooltip(update);
  show($('nav-update'), true);
  notice?.hold(update);
  void notice?.tell();
}
/** Starts the toast about a new version: `quiet()` as in pages/feature-hints.js. What comes up in a busy moment is tried again when a dialog closes, the window is back, a page opens, or at the next check (5 min). */
export function tellReady(quiet) {
  notice = createReadyNotice({quiet, claim: version => window.pilot.updateTold(version).catch(() => false), toast: update => toastMessage({...readyToast(update, () => $('nav-update').click()), target: NO_PLACE.app, tone: 'info'})});
  notice.hold(offered);
  const again = () => void notice.tell();
  for (const name of ['page-opened', 'visibilitychange']) document.addEventListener(name, again);
  document.addEventListener('close', again, true);   // a dialog's close does not bubble
  again();
}

export async function init() {
  offer(await window.pilot.updateState().catch(() => null));
  window.pilot.onUpdate(offer);
  window.pilot.onUpdateStep(step => { $('nav-update-text').textContent = step; });
  $('nav-update').addEventListener('click', async () => {
    const button = $('nav-update');
    notice?.seen();
    if (offered && !await askUpdate(offered)) return;
    button.disabled = true;
    $('nav-update-text').textContent = t('pagesCommon.preparing');
    const result = await window.pilot.updateInstall().catch(error => ({ok: false, text: error.message}));
    if (result.ok) return;  // the app quits and reopens updated
    if (result.manual && result.url) window.pilot.openExternal(result.url);   // the automatic update failed before: the installer by hand
    button.disabled = false;
    $('nav-update-text').textContent = t('pagesMisc.updateRetry');
    toastMessage(t('pagesMisc.updateFailed'), result.text || t('pagesMisc.websiteDownload'), NO_PLACE.app, 'bad');
  });
}
