// App updates: when a newer stable release exists (lib/updater.js), the menu's foot offers it; one click downloads
// it, shows what changes first (pages/update-dialog.js), and Update now swaps the app and restarts (the quit dialog still asks if a job is running).
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {$, show} from './core.js';
import {toastMessage} from './startup.js';
import {updateLabel, updateTooltip} from '../update-label.js';
import {NO_PLACE} from '../targets.js';
import {askUpdate} from './update-dialog.js';

let offered = null;

function offer(update) {
  if (!update) return;
  offered = update;
  $('nav-update-text').textContent = updateLabel(update);
  $('nav-update').title = updateTooltip(update);
  show($('nav-update'), true);
}

export async function init() {
  offer(await window.pilot.updateState().catch(() => null));
  window.pilot.onUpdate(offer);
  window.pilot.onUpdateStep(step => { $('nav-update-text').textContent = step; });
  $('nav-update').addEventListener('click', async () => {
    const button = $('nav-update');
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
