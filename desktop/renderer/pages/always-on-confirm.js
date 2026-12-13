// The one question after the person turned Always on on (owner, 13 Dec 2026: "show a popup to ask the user confirm all the settings that got available after this step"; plan docs/superpowers/plans/2026-12-13-scheduled-apply.md
// 8/10): e-mail notifications and the two Apply schedules with their current values. Every place that turns Always on on sends `always-on-turned-on`; this page does the rest.
// Invariants: once for the install (`settings.alwaysOnAsk`: 'due' from the press, then the time it was shown), never in the demo by itself; nothing is saved before Confirm; Apply for me turns on only through
// allowSchedule (pages/schedule-apply.js: its own question, then Full automation's); the words say that the schedules run with the computer off only after the person agreed to it (lib/cloud-consent-site.js). Guard: test/unit/renderer/always-on-confirm.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {slot} from '../popup-slot.js';
import {DEFAULT_SCHEDULE, scheduleWith} from '../schedule-line.js';
import {$, show} from './core.js';
import {allowSchedule, toldPatch} from './schedule-apply.js';
import {shared} from './shared.js';

const ROWS = {ready: 'aon-confirm-ready', apply: 'aon-confirm-apply'};

/** What Confirm saves, without Apply for me (it has its own question): the notification ways when the e-mail switch moved, else null, and whether Ready to send's time changed. `by`: the ways chosen now. Pure. */
export function changesOf({by = [], schedule = {}}, {email = null, ready}) {
  const had = by.includes('email');
  return {by: email === null || email === had ? null : email ? [...by, 'email'] : by.filter(way => way !== 'email'), ready: Number(schedule.ready ?? DEFAULT_SCHEDULE.ready) === ready ? null : ready};
}

const saveAsk = value => window.pilot.saveSettings({alwaysOnAsk: value});
const reload = async () => { shared.state = await window.pilot.state(); };

// The dialog with the current values. -> {yes, email (null: no address yet, the row is hidden), ready, apply}; Escape and Not now are the same answer.
async function ask(notify) {
  const dialog = $('always-on-confirm-dialog'), schedule = {...DEFAULT_SCHEDULE, ...shared.state.settings.schedule};
  show($('aon-confirm-email-row'), !!notify?.email);
  $('aon-confirm-address').textContent = notify?.email || '';
  $('aon-confirm-email').checked = !!notify?.by?.includes('email');
  for (const [kind, id] of Object.entries(ROWS)) $(id).value = String(schedule[kind]);
  return new Promise(resolve => {
    dialog.returnValue = '';
    dialog.addEventListener('close', () => resolve({yes: dialog.returnValue === 'yes', email: notify?.email ? $('aon-confirm-email').checked : null, ready: Number($(ROWS.ready).value), apply: Number($(ROWS.apply).value)}), {once: true});
    dialog.showModal();
  });
}

/** Shows the question and saves what was confirmed; `changed` redraws Settings' rows. Not now saves nothing, and Ready to send keeps its own notice (pages/schedule-apply.js). `failed` tells the person that the e-mail choice was not saved. */
export async function openAlwaysOnConfirm({changed = () => {}, failed = () => {}} = {}) {
  const [notify, cloud] = await Promise.all([window.pilot.notifyState().catch(() => null), window.pilot.cloudConsent().catch(() => null)]);
  if ($('aon-confirm-where')) $('aon-confirm-where').textContent = t(cloud?.open && cloud.agreed ? 'pagesCloudConsent.runsWhere' : 'pagesAlwaysOnConfirm.where');
  const answer = await ask(notify);
  if (!answer.yes) return;
  const by = notify?.chosen || notify?.by || [], now = changesOf({by: notify?.by?.includes('email') ? [...new Set([...by, 'email'])] : by.filter(way => way !== 'email'), schedule: shared.state.settings.schedule}, answer);
  if (now.by) {
    const saved = await window.pilot.notifySave({by: now.by, email: notify.email}).catch(error => ({ok: false, error: error.message}));
    if (!saved?.ok) failed(saved?.error || '');
    window.dispatchEvent(new Event('notify-refresh'));
  }
  await window.pilot.saveSettings({...toldPatch(), ...(now.ready === null ? {} : {schedule: scheduleWith(shared.state.settings.schedule, 'ready', now.ready)})});   // Confirm was pressed under the words of what Ready to send does
  await reload();
  if (answer.apply !== Number(shared.state.settings.schedule?.apply ?? DEFAULT_SCHEDULE.apply) && await allowSchedule('apply', answer.apply)) {
    await reload();   // Full automation's confirmation may have saved
    await window.pilot.saveSettings({schedule: scheduleWith(shared.state.settings.schedule, 'apply', answer.apply)});
    await reload();
  }
  changed();
}

/** Binds the question once: right after the press that turned Always on on, or at the next start when the app closed before it could show. */
export function init(hooks = {}) {
  if (shared.state?.demo) return;
  const open = async () => {
    if (shared.state.settings.alwaysOnAsk !== 'due' || document.querySelector('dialog[open]') || !$('wizard').hidden) return false;
    await saveAsk(new Date().toISOString());
    await reload();
    openAlwaysOnConfirm(hooks).catch(error => hooks.failed?.(error.message));   // not awaited: the slot only needs to know that it opened
    return true;
  };
  window.addEventListener('always-on-turned-on', async () => {
    await reload();
    if (shared.state.settings.alwaysOnAsk) return;   // asked before, or already on its way
    await saveAsk('due');
    await reload();
    slot.follow({id: 'always-on-confirm', open});
  });
  if (shared.state?.settings?.alwaysOnAsk === 'due') slot.offer({id: 'always-on-confirm', rank: 2, open});
}
