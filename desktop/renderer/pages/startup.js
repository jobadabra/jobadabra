// Start-up: what the window opens on.
import {finalText} from '../../i18n/final-pages.js';
import {isSkipWords} from '../run-skipped.js';
import {pressGetPro} from './pro-press.js';
import {settingsText} from '../../i18n/settings-native.js';
import {t} from '../../i18n/quit-popup.js';
import {showMode, wireMode} from '../assistant-mode.js';
import {wireClaudeAuto} from '../claude-auto.js';
import {refreshClaudeHelp} from '../claude-help.js';
import {applyAiNames} from '../ai-name.js';
import {shared} from './shared.js';
import {$, show} from './core.js';
import {loadJobs} from './jobs.js';
import {guardLeave, openView, remembered} from './nav.js';
import {aiLeaveGuard, bindEngineToast, planChanged} from './ai-engine.js';
import {bindModelToast} from './model-menu.js';
import {bindDownloadToast} from './office-progress.js';
import {bindConsentToast} from './cloud-consent.js';
import {listenForAiNeed, listenForAiStops} from './ai-needed-ask.js';
import {builtInText} from '../ai-engine-view.js';
import {restoreView} from '../view-memory.js';
import {PANEL_KEY, openActivity} from './activity.js';
import {openSetting, refreshServices, settingsPage} from './settings.js';
import {refusal, refusalAction} from '../refusal.js';
import {openTopupDialog} from './topup-dialog.js';
import {toDraft} from './strategy-review.js';
import {openTarget} from './open-target.js';
export {openTarget};   // the Apply result and a notification open the same application destination
import {clean, forTone} from '../targets.js';
import {closeToast, goesByItself, toastStep} from '../own-popup.js';
import {placeToasts, toastsBox, watchPanels, whenClear} from '../toast-place.js';
import {watchPanelCircles} from './panel-watch.js';
import {leadsTo} from '../own-popup-words.js';
import {keepNotice} from '../notice-words.js';
import {seenInDrawer} from '../toast-seen.js';
import {TONES, toneOf} from '../toast-tone.js';
import {icon} from '../icons.js';
import {goStep} from './wizard.js';
import {bindOpenSetting, bindToast} from './linkedin-consent.js';
import {plainError} from '../run-warnings.js';
import {bindSettingToast, saveSetting} from '../setting-save.js';
import {firstWizardStep} from '../language-change.js';

// Why (13 Dec 2026): a modal dialog covers the rest of the window, pop-ups too, so a refusal in a dialog (Always on's Test borrows the Notifications card) was never seen. While one is open the pop-ups live in it; they
// return to the window when it closes.
function overDialog(toasts) {
  const dialog = [...document.querySelectorAll('dialog:modal')].at(-1);
  if ((dialog || document.body) === toasts.parentElement) return;
  (dialog || document.body).append(toasts);
  dialog?.addEventListener('close', () => { if (toasts.parentElement === dialog) document.body.append(toasts); placeToasts(toasts); }, {once: true});
}

// toastMessage(title, body, target, tone) or toastMessage({title, body, target, tone, action, hint, notice}).
// notice: the app raised it by itself (lib/app-notify.js, a finished run), so it goes to the bell's history. target: where its words lead (renderer/targets.js),
// or a NO_PLACE reason when there is none; tone: bad | warn | good | info, its colour and icon (renderer/toast-tone.js). test/unit/renderer/toast-targets.test.js
// checks every call names both.
/** Takes the toast with these words off the screen, if it is still there; the bell keeps it. */
function dropToast(title, body) {
  for (const old of [...toastsBox().children]) if (old.dataset.key === `${title}\n${body}`) old.remove();
}
export function toastMessage(title, body, target = null, tone = 'info') {
  let hint = false, action = null, notice = false, kept = false, about = '', slot = '';
  // action without `run`: its words open the pop-up's own target ("Switch AI" -> Settings' AI card).
  // action: {label, run}, the next step (owner, 7 Oct 2026: "Role added" said nothing about what to do next), run by a press on its words only.
  // Why (14 Dec 2026, replacing 27 Oct's "just clicking them, should produce an action"): the owner pressed "Switched to Claude Code" to close it and it ran Undo: "this is a bad ux".
  if (typeof title === 'object') ({title, body, hint, target = null, action = null, tone = 'info', notice = false, kept = false, kind: about = '', slot = ''} = title);
  if (arguments[0]?.waits) { whenClear(toastsBox(), () => toastMessage({...arguments[0], target, tone, waits: false})); return null; }
  if (!action && isSkipWords(body)) action = {label: finalText('nav32'), run: pressGetPro};   // a skipped run's sentence says Get Pro, whoever sends it
  target = forTone(target, toneOf(tone));
  keepNotice({title, body, target, tone: toneOf(tone), notice, kept, kind: about});   // the bell's history, before a newer toast can replace this one
  // Why (owner, 0.9.93): no toast for the application whose drawer is open: the person is already looking at it.
  if (notice && seenInDrawer(clean(target), {open: shared.openSessionId, shown: !!document.getElementById('ss-drawer-layer') && !document.getElementById('ss-drawer-layer').hidden})) return null;
  // The same message twice (a double click, two checks finding the same thing) replaces the first instead of stacking.
  // slot: a kind of news with one place (a finished run of one kind, renderer/toast-tone.js slotOf): the newest takes the older one's place.
  for (const old of [...toastsBox().children]) if (old.dataset.key === `${title}\n${body}` || (slot && old.dataset.slot === slot)) old.remove();
  const kind = toneOf(tone);
  const toast = Object.assign(document.createElement('div'), {className: `toast tone-${kind}`});
  toast.append(icon(TONES[kind], 'icon toast-icon'));
  toast.dataset.key = `${title}\n${body}`;
  if (slot) toast.dataset.slot = slot;
  toast.append(Object.assign(document.createElement('b'), {textContent: title}), Object.assign(document.createElement('span'), {textContent: body}));
  if (hint) toast.append(Object.assign(document.createElement('small'), {textContent:
    settingsText(window.pilot.platform === 'win32' ? 'toastPermissionWindows' : 'toastPermissionMac')}));
  // The words name the one step: the action when there is one, else the place it is about (renderer/targets.js). A press anywhere else, or ×, closes it.
  const place = clean(target);   // a NO_PLACE reason (a string) is no place
  if (action) toast.append(toastStep(toast, action.label, () => (action.run ? action.run() : openTarget(place))));
  else if (place) toast.append(toastStep(toast, leadsTo(place), () => openTarget(place)));
  toast.append(closeToast(toast));
  if (notice) toast.classList.add('toast-notice');
  if (action || place) toast.classList.add('toast-link');
  toast.addEventListener('click', () => toast.remove());
  overDialog(toastsBox());
  toastsBox().append(toast);
  placeToasts(toastsBox());   // beside an open side panel, never over its × (renderer/toast-place.js)
  goesByItself(toast, hint || action || place || ['bad', 'warn'].includes(kind) ? 15000 : 8000);   // a step to take, or a problem to read, gets longer
  return toast;
}
watchPanels();
watchPanelCircles();   // the same panel opened and closed 3 times in a minute (pages/panel-watch.js)
bindSettingToast(toastMessage);   // every Settings save (setting-save.js)
bindConsentToast(toastMessage);   // a scheduled run our servers refused (pages/cloud-consent.js)
bindToast(toastMessage);   // LinkedIn jobs' messages (pages/linkedin-consent.js)
bindModelToast(toastMessage);
bindDownloadToast(toastMessage);   // a download that a quit had cut off started again (pages/office-progress.js)
bindEngineToast(toastMessage);   // the AI switch's "Switched to <name> · Undo" (pages/ai-engine.js)
bindOpenSetting(openSetting);   // its Chrome way's "connect the extension first" (owner, 3 Dec 2026: Chrome-first)

// A start button's run was refused (renderer/refusal.js): no AI credit or a Free AI line opens the top-up dialog (owner, 26 Oct 2026: "Blocking, but showing a topup
// popup/dialog"; retry: the same press, run again after a promo code added credit); any other reason in a pop-up whose click opens Settings → Plan's card
// when Plan fixes it, else place (what the press was about: a job's row, Recent activity).
// -> the refusal, or null when the run started (then nothing is said here).
export function sayRefused(title, result, {place = null, retry = null} = {}) {
  const why = refusal(result);
  if (!why) return null;
  if (why.credit) { openTopupDialog(why, {action: title.replace(/ did not start$/, ''), retry}); return why; }
  const label = refusalAction(why);
  toastMessage({title, body: why.text, target: label ? {card: 'license'} : place, tone: 'warn'});   // its words open Settings → Plan's card
  return why;
}

let linked = false;   // a clicked notification opened its own place: it wins over the page kept from before
// Run at start-up, in the order the window has always done it (app.js calls each page's init in turn).
export async function init() {
  listenForAiNeed({openAi: () => openSetting('ai')});   // Apply or an AI task with an AI that cannot run asks the AI switch's question (owner, 8 Dec 2026)
  listenForAiStops({openAi: () => openSetting('ai'), builtIn: () => builtInText(shared.plan?.plan).title, settings: () => shared.state?.settings});   // any AI call stopped for good: the app-wide pop-up
  guardLeave('settings', aiLeaveGuard);   // leaving Settings while the AI chosen there cannot run asks first (owner, 8 Dec 2026); here, not at load: nav.js may still be loading (an import cycle)
  applyAiNames();   // the static texts name the AI the user chose (renderer/ai-name.js)
  // A Free AI line found after a run or a refused AI step (lib/ai-caps.js): the top-up dialog, at most once per half hour for steps nobody pressed.
  window.pilot.onAiCap?.(cap => openTopupDialog({cap: cap.capped, resetsAt: cap.resetsAt, pro: cap.pro, text: plainError(cap.message)}));
  // The provider refused the saved AI key: every AI step fails the same way, so one pop-up says why and opens the card that fixes it (lib/ai-key-health.js).
  window.pilot.onAiKeyRejected?.(async () => {
    shared.state = await window.pilot.state();
    refreshServices();   // an open Connections page stops saying "Connected" at once
    toastMessage(settingsText('toastKeyRejected'), settingsText('toastKeyRejectedDetail'), {card: 'ai'}, 'bad');
  });
  // The app made Built-in AI's key again after the window had read its state (lib/ai-free.js keepKey): the AI rows stop saying it is not connected, quietly.
  window.pilot.onAiKeyRenewed?.(async () => {
    shared.state = await window.pilot.state();
    refreshServices();
    planChanged();
  });
  // ---------- start ----------
  // Set up: the app. Without Notion (Notion later) it is only trying, so it opens on Jobs; the pages that need Notion show a gate.
  if (shared.state.settings.setupDone) {
    show($('app'));
    loadJobs();
    // After a reload, an update or a quit: the page and Settings section it was on, once all the code below has loaded
    // (every page's state is declared by then); else Focus. A clicked notification wins (`linked`).
    setTimeout(() => restoreView({document, openView, settingsPage, fallback: shared.state.notion ? 'focus' : 'jobs', taken: () => linked}), 0);
    // The Recent activity panel open over it, on the same run (pages/activity.js PANEL_KEY); its content paints when the runs arrive.
    const panel = remembered(PANEL_KEY);
    if (panel) setTimeout(() => { shared.selectedRun = panel === 'live' ? null : Number(panel) || panel; openActivity(true); }, 0);
  } else {
    show($('wizard'));
    const resume = firstWizardStep(shared.state.settings); // Welcome keeps its optional language dropdown; no extra step (owner, 7 Nov 2026).
    if (resume === 'draft') toDraft(); else goStep(resume);
  }

  // In-window notifications (when macOS blocks system ones).
window.pilot.onToastGone(({title, body}) => dropToast(title, body));
window.pilot.onToast(toast => {
  const shown = !toast.retrySave ? (typeof toast === 'string' ? toast : {...toast}) : {...toast, action: {label: settingsText('retry'), run: () => window.pilot.retrySave(toast.retrySave)}};   // a save Windows held too long: its words retry (lib/save-notice.js)
  if (toast.stopAll) shown.action = {label: t('quitPopup.stopThem'), run: () => window.pilot.sessionsStopExtension()};   // "Continuing N applications" (lib/background-continue-notice.js)
  toastMessage(shown);
});
  window.pilot.onOpenTarget(place => { linked = true; openTarget(place); });   // a clicked system notification

  // Help improve Jobadabra (opt-in anonymous form reports).
  // How much Jobadabra does (renderer/assistant-mode.js): "Do it for me" (the default) or "Let me check each step".
  // The setup shows the mode too (before setupDone): no pop-up there. A refusal answers the settings as they were, so the saved choice is drawn again.
  const save = async (patch, target) => {
    const write = () => window.pilot.saveSettings(patch);
    const saved = shared.state?.settings?.setupDone ? await saveSetting(write, {target}) : await write();
    if (saved) shared.state.settings = saved;
    return shared.state.settings;
  };
  wireMode(patch => save(patch, {card: 'claude'}));
  showMode(shared.state?.settings || {});   // Settings shows the saved choice; nothing saved yet is "Do it for me"
  wireClaudeAuto(patch => save(patch, {card: 'claude'}));   // "Always let Claude finish when I'm stuck" (claude-auto.js)
  refreshClaudeHelp();   // is Claude ready (installed, signed in)? every Claude entry point follows (claude-help.js)
}
