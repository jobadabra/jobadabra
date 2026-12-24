// The two Apply schedules' questions (owner, 13 Dec 2026): what Ready to send does is said once before its first run (the notice after the update, or the line at the end of setup), and turning Apply for me on is confirmed.
// On Pro, Apply for me has no daily limit once the person said yes to those words (`settings.applyAll`: {at, answer}; owner, 24 Dec 2026): asked when it is turned on, and once of those who had it on before.
// Invariant: `settings.readyToldAt` is written only once the person saw the words; lib/scheduled-apply.js starts no Ready to send run without it. Guard: test/unit/renderer/schedule-apply.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {autoConfirmed} from '../apply-settings-model.js';
import {slot} from '../popup-slot.js';
import {moreDue, readyNoticeDue, scheduleWith} from '../schedule-line.js';
import {browserNow} from './browser-progress.js';
import {$, show} from './core.js';
import {shared} from './shared.js';

// Settings → Apply's own save, which asks Full automation's confirmation (pages/apply-settings.js `save`). app.js hands it over: an import would be a circle through settings.js. Without it Apply for me stays off.
let saveApplyMode = async () => null;
/** app.js, at start-up: the save that asks Full automation's confirmation. */
export const useApplySave = save => { saveApplyMode = save; };

// Why (13 Dec 2026): both schedules run in Jobadabra's browser, and nothing said that it was missing. The words name the download and its size; the main button starts it, so nothing more is asked.
const browserMissing = () => { const now = browserNow(); return !!now && now.step !== 'ready'; };
const getBrowser = () => { if (browserMissing()) window.pilot.backgroundBrowserStart().catch(() => {}); };   // its progress and Cancel: Settings' rows and Applying

const word = key => t(`pagesScheduleApply.${key}`);

/** The one dialog, with the words of `name` ('ready' | 'apply', or 'browser' | 'browserApply' for a schedule that the missing browser stops: pages/schedule-needs-browser.js). Resolves true on its main button, false on its second one or Escape. */
export function ask(name) {
  const dialog = $('schedule-apply-dialog');
  $('schedule-apply-title').textContent = word(`${name}Title`);
  $('schedule-apply-text').textContent = word(`${name}Text`);
  const about = name.startsWith('browser');   // the question is the download itself: no second line about it
  show($('schedule-apply-browser'), !about && browserMissing());
  show($('schedule-apply-where'), !about);
  $('schedule-apply-browser').textContent = t('pagesCheckBrowser.readyNotice');
  $('schedule-apply-where').textContent = word('where');
  $('schedule-apply-no').textContent = word(`${name}No`);
  $('schedule-apply-yes').textContent = word(`${name}Yes`);
  return new Promise(resolve => {
    dialog.returnValue = '';
    dialog.addEventListener('close', () => resolve(dialog.returnValue), {once: true});
    dialog.showModal();
  });
}

/** Whether a schedule row may be saved with `value`. A time for Ready to send shows the notice's words first when the person never saw them. Turning Apply for me on asks first, and Full automation's own confirmation follows when Settings has none; a "Not now" at either saves nothing. */
export async function allowSchedule(kind, value) {
  // Why (13 Dec 2026, Gitar on #4660): picking another time marked the person as told without the words (it uploads the CV, it never presses Submit).
  if (kind === 'ready' && Number(value) && !shared.state.settings.readyToldAt) return await openReadyNotice() !== 'no';
  if (kind !== 'apply' || !Number(value) || Number(shared.state.settings.schedule?.apply)) return true;   // off, or only another time: already answered
  const pro = onPro();
  if (await ask(pro ? 'applyAll' : 'apply') !== 'yes') return false;
  const allowed = autoConfirmed(shared.state.settings) || !!await saveApplyMode({mode: 'auto'}, {chosen: true});
  if (allowed) getBrowser();
  if (allowed && pro) await window.pilot.saveSettings(allPatch('yes'));   // the words they agreed to name no limit
  return allowed;
}

const onPro = () => shared.state.license?.kind === 'pro';
const allPatch = answer => ({applyAll: {at: new Date().toISOString(), answer}});

/** Asks it; anything but the main button keeps the limit. */
export async function openMore() {
  const answer = await ask('applyMore');
  await window.pilot.saveSettings(allPatch(answer === 'yes' ? 'yes' : 'no'));
  shared.state = await window.pilot.state();
  return answer;
}

/** The patch that says "the person was told about Ready to send", with their choice when they switched it off. */
export const toldPatch = ({off = false} = {}) => ({readyToldAt: new Date().toISOString(), ...(off ? {schedule: scheduleWith(shared.state.settings.schedule, 'ready', 0)} : {})});

/** Shows the one-time notice. Escape counts as read: the words were on the screen, and the switch stays in Settings. `changed` redraws the rows. Returns the answer: 'yes', 'no' (switched off) or ''. */
export async function openReadyNotice(changed = () => {}) {
  const answer = await ask('ready');
  if (answer === 'yes') getBrowser();
  await window.pilot.saveSettings(toldPatch({off: answer === 'no'}));
  shared.state = await window.pilot.state();
  changed();
  return answer;
}

/** Start-up: an install that was set up before Ready to send existed sees the notice once, through the app's one pop-up slot. Never in the demo. */
export function init({changed}) {
  if (!shared.state.demo && moreDue(shared.state)) slot.offer({id: 'apply-more', rank: 1, open: async () => {
    if (document.querySelector('dialog[open]') || !$('wizard').hidden || !moreDue(shared.state)) return false;
    openMore().catch(() => {});   // not awaited: the slot only needs to know that it opened
    return true;
  }});
  if (shared.state.demo || !readyNoticeDue(shared.state.settings)) return;
  slot.offer({id: 'ready-notice', rank: 1, open: async () => {
    if (document.querySelector('dialog[open]') || !$('wizard').hidden) return false;
    openReadyNotice(changed).catch(() => {});   // not awaited: the slot only needs to know that it opened
    return true;
  }});
}

/** The setup's last step: what to save with setupDone. The line counts as read only when it was on the screen. */
export function setupPatch() {
  if (!$('setup-ready').offsetParent) return {};
  if ($('setup-ready-on').checked) getBrowser();   // the line named the download and its size
  return toldPatch({off: !$('setup-ready-on').checked});
}
/** A setup done before had its own notice: the line is for a first setup only. */
export const showSetupLine = () => { show($('setup-ready'), !shared.state.settings.readyToldAt); show($('setup-ready-browser'), browserMissing()); };
