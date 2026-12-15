// LinkedIn messages, read directly (lib/linkedin-messages.js; owner, 15 Dec 2026: "let's not rely on gmail. Let's read it directly from linkedin"): the Connections row's state line, its
// switch (on by default once LinkedIn is signed in) and "Read now", and their ⌘K entries. The row is listed only while LinkedIn is signed in (pages/services-list.js). Results are
// toasts (owner, 13 Dec 2026: toasts, not in-line messages). Guard: test/unit/renderer/linkedin-messages-row.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {stateWords as wordsOf} from '../linkedin-messages-words.js';
import {el} from '../components.js';
import {say} from './linkedin-consent.js';
import {NO_PLACE} from '../targets.js';

export const view = {loaded: false, on: true, active: false, signedIn: false, last: null, everyHours: 3};
let reading = false;

/** Read the row's state from the app (lib/linkedin-messages.js view) into `view`; a refused call rejects and leaves `view` as it was. -> view. */
export async function refreshMessages() {
  Object.assign(view, await window.pilot.linkedinMessagesState(), {loaded: true});
  return view;
}
// LinkedIn's sign-in changed (pages/linkedin-consent.js): whether the row is listed changes with it.
window.addEventListener('linkedin-changed', () => { refreshMessages().then(() => window.dispatchEvent(new Event('linkedin-messages-changed'))).catch(() => {}); });

const PAUSED = new Set(['signed-out', 'check', 'no-session']);
/** The row's state line for `state` (default the row's own view): renderer/linkedin-messages-words.js stateWords. */
export const stateWords = (state = view, format) => wordsOf(state, format);

async function setOn(on) {
  Object.assign(view, await window.pilot.linkedinMessagesSet(on));
  window.dispatchEvent(new Event('linkedin-messages-changed'));
}

/** "Read now": one read (it joins a scheduled one already running), then one toast with what came of it. */
export async function readNow() {
  if (reading) return;
  reading = true;
  window.dispatchEvent(new Event('linkedin-messages-changed'));
  try {
    Object.assign(view, await window.pilot.linkedinMessagesReadNow());
    const last = view.last || {};
    if (last.state === 'done') say(t('pagesLinkedinMessages.doneTitle'), last.updates ? t('pagesLinkedinMessages.doneSome', {count: last.updates}) : t('pagesLinkedinMessages.doneNone'), NO_PLACE.itself, 'good');
    else if (last.state === 'no-browser') say(t('pagesLinkedinMessages.failedTitle'), t('pagesLinkedinMessages.noBrowser'), NO_PLACE.itself, 'warn');
    else if (!PAUSED.has(last.state)) say(t('pagesLinkedinMessages.failedTitle'), t('pagesLinkedinMessages.failedBody'), NO_PLACE.itself, 'warn');   // a sign-in wall is told by the LinkedIn notice (lib/linkedin-notice.js)
  } finally {
    reading = false;
    window.dispatchEvent(new Event('linkedin-messages-changed'));
  }
}

/** The row's actions: the switch, then "Read now" while on. */
export function messagesActions() {
  const label = el('label', 'check-row');
  const box = Object.assign(document.createElement('input'), {type: 'checkbox', checked: view.on});
  box.setAttribute('aria-label', t('pagesLinkedinMessages.switchLabel'));
  box.addEventListener('change', () => { setOn(box.checked).catch(() => { box.checked = !box.checked; }); });
  label.append(box, el('span', '', t('pagesLinkedinMessages.switchLabel')));
  const group = el('span', 'service-buttons');   // one group, so a narrow row puts both on their own line (components.css)
  group.append(label);
  if (view.on) {
    const button = el('button', 'secondary', reading ? t('pagesLinkedinMessages.reading') : t('pagesLinkedinMessages.readNow'));
    button.disabled = reading;
    button.addEventListener('click', () => { readNow().catch(() => {}); });
    group.append(button);
  }
  return [group];
}

/** ⌘K: read now and the switch, while LinkedIn is signed in. `add(group, label, hint, keywords, run)` (pages/nav.js). */
export function addMessagesCommands(add) {
  refreshMessages().catch(() => {});
  if (!view.signedIn) return;
  if (view.on) add('Settings', t('pagesLinkedinMessages.readNowCommand'), t('pagesLinkedinMessages.hint'), 'linkedin messages inbox recruiter read', () => readNow());
  add('Settings', view.on ? t('pagesLinkedinMessages.turnOff') : t('pagesLinkedinMessages.turnOn'), t('pagesLinkedinMessages.hint'), 'linkedin messages switch', () => setOn(!view.on));
}
