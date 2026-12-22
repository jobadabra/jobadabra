// App updates: when a newer stable release exists (lib/updater.js), the menu's foot offers it; one click downloads
// it, asks first (pages/update-dialog.js, which also opens by itself once per version), and Update now swaps the app and restarts (the quit dialog still asks if a job is running).
// Invariants (owner, 21 Dec 2026: "right now the button is disabled. Not clickable" · "And no way to figure out what's going on"): the button is never disabled; while an install runs, or after it failed, it says that
// install's step and opens its pop-up, and no offer replaces it, except another version's offer after a failure (Try again would install that one). The app holds the state (lib/app-updates.js), so a reloaded window shows it too. Guard: integration/app/screen-update-dialog.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {$, show} from './core.js';
import {toastMessage} from './startup.js';
import {updateLabel, updateTooltip} from '../update-label.js';
import {NO_PLACE} from '../targets.js';
import {createReadyNotice} from '../update-ready.js';
import {updateButton} from '../update-view.js';
import {askUpdate, showUpdate} from './update-dialog.js';
import {pressed} from './press-watch.js';
import {reportUpdate} from './report.js';

let offered = null;
let running = null;   // the install under way or failed, as the app last said it; null: only an offer
let popup = null;   // its pop-up ({draw, open, close}), when one was opened
let notice = null;   // when the pop-up opens by itself, once the window can show it (tellReady)

// A failed install that is over for good: the app now offers another version, and that one is what a press installs.
const outdated = state => state?.step === 'failed' && !!offered && offered.version !== state.version;
/** Takes the version the app offers ({version, beta, rollback}; null: none, nothing changes) and says it on the menu foot's button. A running install keeps the button; a failed one of another version gives way. */
export function offer(update) {
  if (!update) return;
  offered = update;
  if (outdated(running)) running = null;
  if (running) return;
  $('nav-update-text').textContent = updateLabel(update);
  $('nav-update').title = updateTooltip(update);
  show($('nav-update'), true);
  notice?.hold(update);
  void notice?.tell();
}
// Its buttons read the state at the press: a newer version may have replaced the failure while the pop-up stood open, and both ways on are then that version's.
const openRunning = () => {
  popup = showUpdate(running, {again: () => (running ? void install({again: true}) : $('nav-update').click()), page: () => window.pilot.openExternal((running || offered).url), report: () => { if (running) void reportUpdate(running); }});
};
// One report of the install. Its first one opens the pop-up, whoever started it (this window's Update now, the menu's, Back to stable); one that fails with the pop-up closed says so in a toast too.
export function report(state) {
  if (!state) return;
  const fresh = running?.started !== state.started, failed = state.step === 'failed' && running?.step !== 'failed';
  running = state;
  $('nav-update-text').textContent = $('nav-update').title = updateButton(state);
  show($('nav-update'), true);
  if (popup?.open()) popup.draw(state);
  else if (fresh && state.step !== 'failed') openRunning();
  else if (failed) toastMessage(t('pagesMisc.updateFailed'), state.error || t('pagesMisc.websiteDownload'), NO_PLACE.app, 'bad');
}
/** Starts the install; its steps and its failure come as reports. Only an answer without any (nothing to install, an update that failed before) is said here. */
async function install(options) {
  const before = running?.started;
  pressed('update');
  const result = await window.pilot.updateInstall(options).catch(error => ({ok: false, text: error.message}));
  if (result.ok || result.stopped) return;
  if (result.manual && result.url) window.pilot.openExternal(result.url);   // the automatic update failed before: the installer by hand
  if (running?.started === before) toastMessage(t('pagesMisc.updateFailed'), result.text || t('pagesMisc.websiteDownload'), NO_PLACE.app, 'bad');
}
const typing = () => !!document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');
/** Lets the pop-up about a new version open by itself: `quiet()` as in pages/feature-hints.js. What comes up in a busy moment is tried again when a dialog closes, the window is back, a page opens, or at the next check (5 min). */
export function tellReady(quiet) {
  notice = createReadyNotice({quiet: () => quiet() || typing(), claim: version => window.pilot.updateTold(version).catch(() => false), open: () => $('nav-update').click()});
  notice.hold(offered);
  const again = () => void notice.tell();
  for (const name of ['page-opened', 'visibilitychange']) document.addEventListener(name, again);
  document.addEventListener('close', again, true);   // a dialog's close does not bubble
  again();
}

/** The menu's Check for Updates… opens what the button opens. A pop-up of a failure that a newer version replaced gives way to that version's. */
export function showFromMenu() {
  if (!running && popup?.open()) popup.close();
  if ($('update-dialog')?.open) return;
  if (running) openRunning(); else if (offered) $('nav-update').click();
}

export async function init() {
  offer(await window.pilot.updateState().catch(() => null));
  window.pilot.onUpdate(offer);
  window.pilot.onUpdateProgress(report);
  window.pilot.onUpdateShow(showFromMenu);
  const now = await window.pilot.updateProgress().catch(() => null);
  if (now && !running && !outdated(now)) { running = now; report(now); }   // the window was reloaded in the middle: the button says so, no pop-up by itself
  $('nav-update').addEventListener('click', async () => {
    notice?.seen();
    if (running?.step === 'restart') { await install(); return; }   // still here: the quit was called off, so the press asks for the restart again
    if (running) { openRunning(); return; }
    if (offered && !await askUpdate(offered)) return;
    if (!running) $('nav-update-text').textContent = t('pagesCommon.preparing');
    await install();
    if (!running && offered) offer(offered);
  });
}
