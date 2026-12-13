// Always on is on already: the one question at start about sending applications to our servers, and its line with one button on Settings' "On our servers" card (a later yes, or taking it back).
// Owner, 13 Dec 2026 (relayed): asked once; a no keeps the search ("Search stays on"). Nothing of this shows while the site says the cloud is closed (lib/cloud-consent-site.js). Guard: test/unit/renderer/cloud-consent-ask.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill, tile} from '../components.js';
import {slot} from '../popup-slot.js';
import {askCloudConsent} from './always-on-protect.js';
import {$, show} from './core.js';
import {settingDone} from '../setting-save.js';
import {shared} from './shared.js';

const word = key => t(`pagesCloudConsent.${key}`);

/** A line about applications the app still asks our servers about after a deletion, or ''. Pure. */
export const uncheckedLine = done => (done?.unchecked ? t('pagesCloudConsent.unchecked', {count: done.unchecked}) : '');
/** What the card shows: null (nothing), or {line, button, agreed}. Pure. */
export const consentLine = (on, consent) => (!on || !consent?.open ? null : consent.agreed ? {line: word('rowOn'), button: word('stop'), agreed: true} : {line: word('rowOff'), button: word('allow'), agreed: false});

/** Draws the line and its button under the card's status, once per refresh of the card. */
export async function drawConsent(on) {
  const view = consentLine(on, on ? await window.pilot.cloudConsent().catch(() => null) : null), row = $('hosted-consent');
  shared.formsCloud = !!view?.agreed;
  document.dispatchEvent(new Event('forms-cloud'));   // Schedules names where the two Apply schedules run
  if (!row) return;
  show(row, !!view);
  if (!view) return;
  $('hosted-consent-line').textContent = view.line;
  $('hosted-consent-pill').replaceChildren(pill(word(view.agreed ? 'pillOn' : 'pillOff'), view.agreed ? 'good' : 'neutral', {dot: view.agreed}));
  const button = $('hosted-consent-go');
  button.textContent = view.button;
  button.onclick = async () => {
    if (!view.agreed && !await askCloudConsent({on: true})) return;
    button.disabled = true;
    const done = await window.pilot.cloudConsent(view.agreed ? 'no' : 'yes').catch(error => ({ok: false, error: error.message}));
    button.disabled = false;
    settingDone({...done, error: view.agreed ? word('stopFailed') : done.error}, {done: view.agreed ? word('stopped') : '', body: uncheckedLine(done), target: {card: 'hosted'}});
    drawConsent(on);
  };
}

/** The card's part, hidden until drawConsent has something to say. */
export function consentRow() {
  const line = el('p', 'muted small'), go = el('button', 'secondary'), state = el('span'), head = el('div', 'aon-title', el('b', '', word('rowTitle'))), text = el('div', 'aon-text'), actions = el('div', 'aon-actions'), row = el('div', 'aon-row aon-stack');
  state.id = 'hosted-consent-pill'; head.append(' ', state); text.append(head, line); actions.append(go);
  row.id = 'hosted-consent'; line.id = 'hosted-consent-line'; go.id = 'hosted-consent-go'; row.hidden = true;
  row.append(tile('send'), text, actions);
  return row;
}

/** Asks once at start, in the one pop-up slot. Until the person answers, nothing is sent. */
export async function offerConsent(on) {
  const consent = on ? await window.pilot.cloudConsent().catch(() => null) : null;
  if (!consent?.open || consent.answered || consent.agreed) return;
  slot.offer({id: 'cloud-consent', rank: 3, open: async () => {
    if (document.querySelector('dialog[open]')) return false;
    askCloudConsent({on: true}).then(yes => window.pilot.cloudConsent(yes ? 'yes' : 'no')).then(() => drawConsent(on)).catch(() => {});   // not awaited: the slot only needs to know that it opened
    return true;
  }});
}
