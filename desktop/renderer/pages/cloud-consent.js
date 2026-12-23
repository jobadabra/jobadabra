// Always on is on already: the one question at start about sending applications to our servers, and its line with one button on Settings' "On our servers" card (a later yes).
// Owner, 13 Dec 2026 (relayed): asked once; a no keeps the search ("Search stays on"). Nothing of this shows while the site says the cloud is closed (lib/cloud-consent-site.js). Guard: test/unit/renderer/cloud-consent-ask.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill, tile} from '../components.js';
import {slot} from '../popup-slot.js';
import {consentLine} from '../cloud-consent-ask.js';
import {askCloudConsent, askHeldCopy} from './always-on-protect.js';
import {$, show} from './core.js';
import {settingDone} from '../setting-save.js';
import {shared} from './shared.js';
import {refusedWords} from '../schedule-line.js';

let toastMessage = () => null;
/** Takes startup.js toastMessage, once at start: startup.js reaches this page, so importing it here would be a cycle. */
export const bindConsentToast = toast => { toastMessage = toast; };

const word = key => t(`pagesCloudConsent.${key}`);

/** A line about applications the app still asks our servers about after a deletion, or ''. Pure. */
export const uncheckedLine = done => (done?.unchecked ? t('pagesCloudConsent.unchecked', {count: done.unchecked}) : '');

/** Draws the line and its button under the card's status, once per refresh of the card. */
export async function drawConsent(on) {
  const consent = on ? await window.pilot.cloudConsent().catch(() => null) : null, view = consentLine(on, consent), row = $('hosted-consent');
  // Why (13 Dec 2026): a yes alone is no promise: our servers take these runs only with Pro, credit and a form left today, and Schedules said "your Mac can be off" to everyone who agreed.
  shared.formsRefused = view?.agreed ? view.refused : '';
  shared.formsCloud = !!view?.agreed && !view.refused;
  document.dispatchEvent(new Event('forms-cloud'));   // Schedules names where the two Apply schedules run
  if (!row) return;
  show(row, !!view);
  if (!view) return;
  $('hosted-consent-line').textContent = view.line;
  $('hosted-consent-pill').replaceChildren(pill(word(view.agreed ? 'pillOn' : 'pillOff'), view.refused ? 'warn' : view.agreed ? 'good' : 'neutral', {dot: view.agreed}));
  const button = $('hosted-consent-go');
  // Why (23 Dec 2026, owner: "keep my cv on my computer doesn't make any sense if he agrees to enable always on"): after a yes there is no button here; "Turn off and delete" on the same card takes the yes back and deletes everything.
  show(button, !!view.button);
  button.textContent = view.button;
  button.onclick = async () => {
    const yes = await askCloudConsent({on: true, copy: consent.copy?.open === true});
    if (!yes) return;
    button.disabled = true;
    const done = await window.pilot.cloudConsent(saidYes(yes)).catch(error => ({ok: false, error: error.message}));
    button.disabled = false;
    settingDone(done, {done: '', body: uncheckedLine(done), target: {card: 'hosted'}});
    drawConsent(on);
  };
}

/** The app's word for a yes of askCloudConsent: 'yes-copy' when its words said the 7 more days too. Pure. */
const saidYes = yes => (yes === 'copy' ? 'yes-copy' : 'yes');

/** The card's part, hidden until drawConsent has something to say. */
export function consentRow() {
  const line = el('p', 'muted small'), go = el('button', 'secondary'), state = el('span'), head = el('div', 'aon-title', el('b', '', word('rowTitle'))), text = el('div', 'aon-text'), actions = el('div', 'aon-actions'), row = el('div', 'aon-row aon-stack');
  state.id = 'hosted-consent-pill'; head.append(' ', state); text.append(head, line); actions.append(go);
  row.id = 'hosted-consent'; line.id = 'hosted-consent-line'; go.id = 'hosted-consent-go'; row.hidden = true;
  row.append(tile('send'), text, actions);
  return row;
}

/** At the app's start: a run our servers refused when the app closed (settings.cloudRunRefused, lib/cloud-runs.js), said once, with the reason, when its time passed meanwhile. */
export function tellRefusedRun(settings = shared.state?.settings, now = Date.now()) {
  const missed = settings?.cloudRunRefused;
  if (!missed) return;
  window.pilot.saveSettings({cloudRunRefused: null});
  if (!(missed.slot <= now)) return;   // still to come: this computer runs it
  toastMessage({title: t('pagesCloudConsent.missedTitle', {task: t(`screenStaticAutomation.${missed.kind === 'apply' ? 'text337' : 'text334'}`)}), body: refusedWords(missed.code || 'other'), target: {card: missed.code === 'pro' ? 'plan' : 'hosted'}, tone: 'warn', notice: true});
}

/** Asks once at start, in the one pop-up slot. Until the person answers, nothing is sent. */
export async function offerConsent(on) {
  const consent = on ? await window.pilot.cloudConsent().catch(() => null) : null;
  if (consent?.open && consent.agreed && consent.copy?.open && !consent.copy.answered) return offerCopy();
  if (!consent?.open || consent.answered || consent.agreed) return;
  slot.offer({id: 'cloud-consent', rank: 3, open: async () => {
    if (document.querySelector('dialog[open]')) return false;
    askCloudConsent({on: true, copy: consent.copy?.open === true}).then(yes => window.pilot.cloudConsent(yes ? saidYes(yes) : 'no')).then(() => drawConsent(on)).catch(() => {});   // not awaited: the slot only needs to know that it opened
    return true;
  }});
}

// Who agreed before the 7 more days existed is asked about them once, the same way.
function offerCopy() {
  slot.offer({id: 'held-copy', rank: 3, open: async () => {
    if (document.querySelector('dialog[open]')) return false;
    askHeldCopy().then(yes => window.pilot.cloudConsent(yes ? 'copy-yes' : 'copy-no')).catch(() => {});
    return true;
  }});
}
