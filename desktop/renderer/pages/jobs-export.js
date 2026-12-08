// Jobs page, "Export" (Pro): saves the jobs on screen, or all of them, as a spreadsheet file. The lock here is only a hint: the main process checks the licence
// (lib/jobs-export-handlers.js). A free person always sees the button with a Pro label: with paying off it opens the Upgrade dialog, with paying on Settings → Plan (renderer/pro-gate.js).
// Guarded by: test/unit/main/jobs-export.test.js, test/guards/money/pro-gate.test.js.
import {counted as countedLabel} from './page-counts.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, openMenu} from '../components.js';
import {$, show} from './core.js';
import {shared} from './shared.js';
import {jobsState} from './jobs-state.js';
import {openProGate} from './pro-upgrade-dialog.js';
import {exportState} from '../pro-gate.js';
import {toastMessage} from './startup.js';
import {NO_PLACE} from '../targets.js';

const plural = n => countedLabel('job', n);
export {exportState};

export async function exportJobs(options) {
  const answer = await window.pilot.exportJobs(options);
  if (answer?.pro) openProGate();
  else if (answer?.ok) toastMessage(t('pagesShortJobs.m174', {"plural": plural(answer.count)}), answer.file, NO_PLACE.outside, 'good');
  else if (answer?.error) toastMessage(t('pagesJobs.saveListFailed'), answer.error, {view: 'jobs'}, 'bad');
}

export function renderExport() {
  const button = $('jobs-export'), mode = exportState(shared.licenseState || {});
  show(button, true);
  button.classList.toggle('is-locked', mode === 'locked');
  button.querySelector('.ui-pill')?.remove();
  if (mode === 'locked') button.append(' ', el('span', 'ui-pill tone-info', 'Pro'));
}

export function wireExport() {
  $('jobs-export').addEventListener('click', event => openExportMenu(event.currentTarget));
}

/** Export's two choices under an anchor: the ••• beside Find jobs, where Export lives since 8 Dec 2026 (pages/actions.js), or its own out-of-sight button. Locked: the Pro gate. */
export function openExportMenu(anchor) {
  if (exportState(shared.licenseState || {}) === 'locked') return openProGate();
  const shown = jobsState.visible || [], all = shared.allJobs || [];
  openMenu(anchor, [
    {label: t('pagesShortJobs.m175', {"plural": plural(shown.length)}), detail: t('pagesControlStatus.listShows'), disabled: !shown.length, run: () => exportJobs({urls: shown.map(job => job.url)})},
    {label: t('pagesShortJobs.m176', {"plural": plural(all.length)}), detail: t('pagesControlStatus.everyJob'), disabled: !all.length, run: () => exportJobs({all: true})},
  ]);
}
