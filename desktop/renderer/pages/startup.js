// Start-up: what the window opens on.
import {settingsText} from '../../i18n/settings-native.js';
import {showMode, wireMode} from '../assistant-mode.js';
import {wireClaudeAuto} from '../claude-auto.js';
import {refreshClaudeHelp} from '../claude-help.js';
import {applyAiNames} from '../ai-name.js';
import {shared} from './shared.js';
import {$, show} from './core.js';
import {loadJobs} from './jobs.js';
import {guardLeave, openView, remembered} from './nav.js';
import {aiLeaveGuard, bindEngineToast} from './ai-engine.js';
import {bindModelToast} from './model-menu.js';
import {bindDownloadToast} from './office-progress.js';
import {bindConsentToast} from './cloud-consent.js';
import {listenForAiNeed} from './ai-needed-ask.js';
import {restoreView} from '../view-memory.js';
import {PANEL_KEY, openActivity} from './activity.js';
import {openSetting, refreshServices, settingsPage} from './settings.js';
import {refusal, refusalAction} from '../refusal.js';
import {openTopupDialog} from './topup-dialog.js';
import {toDraft} from './strategy-review.js';
import {openTarget} from './open-target.js';
import {clean} from '../targets.js';
import {closeToast} from '../own-popup.js';
import {leadsTo} from '../own-popup-words.js';
import {keepNotice} from '../notice-words.js';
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
  dialog?.addEventListener('close', () => { if (toasts.parentElement === dialog) document.body.append(toasts); }, {once: true});
}

// toastMessage(title, body, target, tone) or toastMessage({title, body, target, tone, action, hint, notice, stay}).
// notice: the app raised it by itself (lib/app-notify.js, a finished run), so it names where its click leads; stay: it needs the person, so it waits for a click or its × (owner, 13 Dec 2026). target: where a click leads (renderer/targets.js),
// or a NO_PLACE reason when there is none; tone: bad | warn | good | info, its colour and icon (renderer/toast-tone.js). test/unit/renderer/toast-targets.test.js
// checks every call names both.
export function toastMessage(title, body, target = null, tone = 'info') {
  let hint = false, action = null, notice = false, stay = false, kept = false, about = '', slot = '';
  // action: {label, run}, the next step, run by a click on the pop-up itself (owner, 7 Oct 2026: "Role added" said nothing about what to do next;
  // 27 Oct 2026: "The toast notifications shouldn't really have a button, but just clicking them, should produce an action"). No button in a pop-up.
  if (typeof title === 'object') ({title, body, hint, target = null, action = null, tone = 'info', notice = false, stay = false, kept = false, kind: about = '', slot = ''} = title);
  keepNotice({title, body, target, tone: toneOf(tone), notice, kept, kind: about});   // the bell's history, before a newer toast can replace this one
  // The same message twice (a double click, two checks finding the same thing) replaces the first instead of stacking.
  // slot: a kind of news with one place (a finished run of one kind, renderer/toast-tone.js slotOf): the newest takes the older one's place.
  for (const old of [...$('toasts').children]) if (old.dataset.key === `${title}\n${body}` || (slot && old.dataset.slot === slot)) old.remove();
  const kind = toneOf(tone);
  const toast = Object.assign(document.createElement('div'), {className: `toast tone-${kind}`});
  toast.append(icon(TONES[kind], 'icon toast-icon'));
  toast.dataset.key = `${title}\n${body}`;
  if (slot) toast.dataset.slot = slot;
  toast.append(Object.assign(document.createElement('b'), {textContent: title}), Object.assign(document.createElement('span'), {textContent: body}));
  if (hint) toast.append(Object.assign(document.createElement('small'), {textContent:
    settingsText(window.pilot.platform === 'win32' ? 'toastPermissionWindows' : 'toastPermissionMac')}));
  // One click, one thing: the action when there is one, else open what the pop-up is about (renderer/targets.js); the others just close.
  const place = clean(target);   // a NO_PLACE reason (a string) is no place
  if (action) { toast.append(Object.assign(document.createElement('small'), {className: 'toast-next', textContent: `${action.label} ›`})); toast.title = settingsText('toastClickAction', {action: action.label}); }
  else if (place) { toast.title = settingsText('toastClickOpen'); if (notice) toast.append(Object.assign(document.createElement('small'), {className: 'toast-next', textContent: `${leadsTo(place)} ›`})); }
  if (stay) toast.append(closeToast(toast));
  if (action || place) toast.classList.add('toast-link');
  toast.addEventListener('click', () => { toast.remove(); if (action) action.run(); else if (place) openTarget(place); });
  overDialog($('toasts'));
  $('toasts').append(toast);
  if (!stay) setTimeout(() => toast.remove(), hint || action ? 20000 : 8000);   // a step to take stays long enough to take it
  return toast;
}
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
  toastMessage({title, body: why.text, target: label ? {card: 'license'} : place, tone: 'warn'});   // the click opens Settings → Plan's card (no button)
  return why;
}

// Run at start-up, in the order the window has always done it (app.js calls each page's init in turn).
export async function init() {
  listenForAiNeed({openAi: () => openSetting('ai')});   // Apply or an AI task with an AI that cannot run asks the AI switch's question (owner, 8 Dec 2026)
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
  // ---------- start ----------
  // Set up: the app. Without Notion (Notion later) it is only trying, so it opens on Jobs; the pages that need Notion show a gate.
  if (shared.state.settings.setupDone) {
    show($('app'));
    loadJobs();
    // After a reload (⌘R), the page and Settings section it was on, once all the code below has loaded (every page's
    // state is declared by then); else Focus.
    setTimeout(() => restoreView({document, openView, settingsPage, fallback: shared.state.notion ? 'focus' : 'jobs'}), 0);
    // The Recent activity panel open over it, on the same run (pages/activity.js PANEL_KEY); its content paints when the runs arrive.
    const panel = remembered(PANEL_KEY);
    if (panel) setTimeout(() => { shared.selectedRun = panel === 'live' ? null : Number(panel) || panel; openActivity(true); }, 0);
  } else {
    show($('wizard'));
    const resume = firstWizardStep(shared.state.settings); // Welcome keeps its optional language dropdown; no extra step (owner, 7 Nov 2026).
    if (resume === 'draft') toDraft(); else goStep(resume);
  }

  // In-window notifications (when macOS blocks system ones).
window.pilot.onToast(toast => {
  const shown = toast.retrySave ? {...toast, action: {label: settingsText('retry'), run: () => window.pilot.retrySave(toast.retrySave)}} : toast;   // a save Windows held too long: the click retries (lib/save-notice.js)
  toastMessage(shown);
});
  window.pilot.onOpenTarget(openTarget);   // a clicked system notification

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
