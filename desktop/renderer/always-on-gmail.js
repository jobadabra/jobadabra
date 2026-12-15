// Gmail on Always on, the window's row (owner, 15 Dec 2026: "Yes, ON by default"; lib/hosted-gmail.js owns the switch): on the "our servers" Always on card, "Read your Gmail" with
// its switch, in the place of the "Gmail & Calendar stay on this computer" row (that row stays on the "your own accounts" card). Guard: test/unit/renderer/always-on-device-only.test.js.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {el, tile} from './components.js';

/** The row: a tile, the name and its line, then the switch (a checkbox in a check-row, as the AI fallback switch). `pilot` is window.pilot (a test passes a fake). */
export function gmailRow(pilot = globalThis.window?.pilot) {
  const node = el('div', 'aon-row aon-stack');
  node.dataset.alwaysOnGmail = '';
  const text = el('div', 'aon-text');
  text.append(el('b', '', t('helperMore.alwaysOnGmail')), el('p', 'muted small', t('helperMore.alwaysOnGmailLine')));
  const label = el('label', 'check-row');
  const box = Object.assign(document.createElement('input'), {type: 'checkbox', checked: true});
  box.setAttribute('aria-label', t('helperMore.alwaysOnGmailSwitch'));
  box.addEventListener('change', () => { pilot?.alwaysOnGmailSet(box.checked).then(now => { box.checked = !!now?.on; }, () => { box.checked = !box.checked; }); });
  pilot?.alwaysOnGmailState?.().then(now => { box.checked = now?.on !== false; }, () => {});
  label.append(box);
  node.append(tile('mail', 'signal'), text, label);
  return node;
}
