// A schedule that is on (Ready to send, Apply for me) and cannot run because Jobadabra's browser is missing: the pop-up that asks for the download, and its row in Focus → Your move until the browser is there.
// Why (13 Dec 2026, owner, on Settings' rows that only said it): "we should popup if this is a problem/blocking. User cannot see it and cannot resolve it".
// Invariants: at most one such pop-up a day, for both schedules together; never over another dialog or in setup (renderer/popup-slot.js tries again at the next moment); nothing while the browser is being downloaded; a run our servers hold needs no browser here.
// Asked at the app's start, when Focus opens, and by main just before a run that would be skipped (lib/scheduled-apply.js). Guard: test/unit/renderer/schedule-needs-browser.test.js.
import {el} from '../components.js';
import {icon} from '../icons.js';
import {slot} from '../popup-slot.js';
import {browserNow} from './browser-progress.js';
import {$, show} from './core.js';
import {ask} from './schedule-apply.js';
import {askDue, dayOf, moveOf, runsHere} from './schedule-browser.js';
import {shared} from './shared.js';

const DAY = 'jp.browser.asked';   // the day the last pop-up was answered or closed, kept on this computer: the browser is this computer's too

/** Draws the row into Focus' own list `box`; `shown`: whether Your move is on the screen. The same action keeps its button, so a press lands while the progress moves. Returns how many rows it is (0 or 1). */
export function drawMove(box, shown = true) {
  const move = moveOf(shared.state?.settings, browserNow());
  show(box, shown && !!move);
  if (!move) { box.replaceChildren(); return 0; }
  const held = box.querySelector('button');
  if (held?.dataset.action === move.action) {
    box.querySelector('.focus-headline').textContent = move.headline; box.querySelector('.focus-meta').textContent = move.detail; held.textContent = move.button;
    return 1;
  }
  const li = el('li', 'focus-item tone-warn'), round = el('span', 'focus-round'), body = el('div', 'focus-body'), top = el('div', 'focus-top'), actions = el('div', 'focus-actions');
  round.append(icon('alert'));
  top.append(el('span', 'focus-headline', move.headline));
  body.append(top, el('div', 'focus-meta muted small', move.detail));
  const press = Object.assign(el('button', move.action === 'cancel' ? 'secondary' : 'primary', move.button), {type: 'button'});
  press.dataset.action = move.action;
  press.addEventListener('click', () => (move.action === 'cancel' ? window.pilot.backgroundBrowserCancel() : window.pilot.backgroundBrowserStart()));
  actions.append(press);
  li.append(round, body, actions);
  box.replaceChildren(li);
  return 1;
}

// Closes the pop-up by itself once nothing is missing any more: the browser is there, or its download began elsewhere. Why (14 Dec 2026, live check): it went on asking for a download that was done.
function closeWhenThere(dialog) {
  const look = () => { if (dialog.open && ['ready', 'checking', 'download', 'unpack'].includes(browserNow()?.step)) dialog.close(); };
  document.addEventListener('browser-progress', look);
  dialog.addEventListener('close', () => document.removeEventListener('browser-progress', look), {once: true});
}

/** Opens the pop-up when it is due. Resolves true when it opened: the slot then shows nothing else. */
export async function openNeedsBrowser() {
  if (!askDue(shared.state?.settings, browserNow(), localStorage.getItem(DAY)) || document.querySelector('dialog[open]') || !$('wizard').hidden) return false;
  closeWhenThere($('schedule-apply-dialog'));
  ask(runsHere(shared.state.settings)[0] === 'ready' ? 'browser' : 'browserApply').then(answer => {
    localStorage.setItem(DAY, dayOf());   // Why (14 Dec 2026, the owner's app): it was set when the pop-up opened, so a restart while it was open lost it for the whole day and every run went on waiting
    if (answer === 'yes') return window.pilot.backgroundBrowserStart();
  }).catch(() => {});   // not awaited: the slot only needs to know that it opened
  return true;
}

/** Start-up (app.js): now, each time Focus opens, and when main says that a run is about to be skipped. */
export function init() {
  const offer = () => { if (runsHere(shared.state?.settings).length && (localStorage.getItem(DAY) || '') < dayOf()) slot.offer({id: 'needs-browser', rank: 2, urgent: true, open: openNeedsBrowser}); };
  document.addEventListener('page-opened', ({detail}) => { if (detail === 'focus') offer(); });
  window.pilot.onScheduleBrowser(offer);
  offer();
}
