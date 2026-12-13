// The two Apply schedules' questions (owner, 13 Dec 2026): what Ready to send does is said once before its first run (the notice after the update, or the line at the end of setup), and turning Apply for me on is confirmed.
// Invariant: `settings.readyToldAt` is written only once the person saw the words; lib/scheduled-apply.js starts no Ready to send run without it. Guard: test/unit/renderer/schedule-apply.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {autoConfirmed} from '../apply-settings-model.js';
import {slot} from '../popup-slot.js';
import {readyNoticeDue, scheduleWith} from '../schedule-line.js';
import {save as saveApplyMode} from './apply-settings.js';
import {$, show} from './core.js';
import {shared} from './shared.js';

const word = key => t(`pagesScheduleApply.${key}`);

/** The one dialog, with the words of `name` ('ready' | 'apply'). Resolves true on its main button, false on its second one or Escape. */
function ask(name) {
  const dialog = $('schedule-apply-dialog');
  $('schedule-apply-title').textContent = word(`${name}Title`);
  $('schedule-apply-text').textContent = word(`${name}Text`);
  $('schedule-apply-where').textContent = word('where');
  $('schedule-apply-no').textContent = word(`${name}No`);
  $('schedule-apply-yes').textContent = word(`${name}Yes`);
  return new Promise(resolve => {
    dialog.returnValue = '';
    dialog.addEventListener('close', () => resolve(dialog.returnValue), {once: true});
    dialog.showModal();
  });
}

/** Whether a schedule row may be saved with `value`. Turning Apply for me on asks first, and Full automation's own confirmation follows when Settings has none; a "Not now" at either saves nothing. */
export async function allowSchedule(kind, value) {
  if (kind !== 'apply' || !Number(value) || Number(shared.state.settings.schedule?.apply)) return true;   // off, or only another time: already answered
  if (await ask('apply') !== 'yes') return false;
  return autoConfirmed(shared.state.settings) || !!await saveApplyMode({mode: 'auto'}, {chosen: true});
}

/** The patch that says "the person was told about Ready to send", with their choice when they switched it off. */
export const toldPatch = ({off = false} = {}) => ({readyToldAt: new Date().toISOString(), ...(off ? {schedule: scheduleWith(shared.state.settings.schedule, 'ready', 0)} : {})});

/** Shows the one-time notice. Escape counts as read: the words were on the screen, and the switch stays in Settings. `changed` redraws the rows. */
export async function openReadyNotice(changed = () => {}) {
  const answer = await ask('ready');
  await window.pilot.saveSettings(toldPatch({off: answer === 'no'}));
  shared.state = await window.pilot.state();
  changed();
}

/** Start-up: an install that was set up before Ready to send existed sees the notice once, through the app's one pop-up slot. Never in the demo. */
export function init({changed}) {
  if (shared.state.demo || !readyNoticeDue(shared.state.settings)) return;
  slot.offer({id: 'ready-notice', rank: 1, open: async () => {
    if (document.querySelector('dialog[open]') || !$('wizard').hidden) return false;
    openReadyNotice(changed).catch(() => {});   // not awaited: the slot only needs to know that it opened
    return true;
  }});
}

/** The setup's last step: what to save with setupDone. The line counts as read only when it was on the screen. */
export const setupPatch = () => ($('setup-ready').offsetParent ? toldPatch({off: !$('setup-ready-on').checked}) : {});
/** A setup done before had its own notice: the line is for a first setup only. */
export const showSetupLine = () => show($('setup-ready'), !shared.state.settings.readyToldAt);
