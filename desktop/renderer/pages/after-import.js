// Focus → "Your data is back": the first card after a backup was imported, until nothing is left or it is hidden (owner, 30 Dec 2026, "I approve" to the design after a lost Mac).
// Why a card and not a pop-up: each button leads away to connect one thing, and the rest must still be there on the way back. It also shows while Focus waits for Notion (feature-hints.css).
// Which rows: ../after-import-model.js. The switches it names were turned off by lib/after-import.js. Guard: test/unit/renderer/after-import.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {icon} from '../icons.js';
import {leftToReconnect, opensAi, rowText} from '../after-import-model.js';
import {usingFree} from '../ai-engine-view.js';
import {inNotion, storeName} from '../store-words.js';
import {shared} from './shared.js';
import {aiReady} from './core.js';
import {gmailConnected, refreshGmailConnection} from './activity-basics.js';
import {notionConnected, openNotionConnect} from './notion-connect.js';
import {openView} from './nav.js';
import {openSetting} from './settings.js';

const word = key => t(`pagesAfterImport.${key}`);
const ROWS = {   // `name`: a name that is the same in every language, as in Settings (services-list.js)
  account: {icon: 'cloud', go: () => word('accountGo'), run: () => openSetting('data')},
  ai: {name: 'AI', icon: 'bot', go: () => word('aiGo'), run: () => openSetting('ai')},
  notion: {icon: 'layers', go: () => t('pagesCommon.connect'), run: () => openNotionConnect({reason: 'focus', where: 'view', from: 'after-import', then: () => openView('focus')})},
  cv: {icon: 'file', go: () => t('pagesCommon.add'), run: () => openSetting('cv')},
  gmail: {name: 'Gmail', icon: 'mail', go: () => t('pagesCommon.connect'), run: () => openSetting('gmail')},
  telegram: {name: 'Telegram', icon: 'send', go: () => t('pagesCommon.connect'), run: () => openSetting('telegram')},
  always: {icon: 'cloud', off: true, go: () => t('pagesCommon.turnOn'), run: () => openSetting('hosted')},
  mode: {icon: 'zap', off: true, go: () => t('pagesCommon.turnOn'), run: () => openSetting('apply-mode')},
  times: {icon: 'clock', off: true, go: () => t('pagesCommon.turnOn'), run: () => openSetting('schedule')},
};

const focusView = () => document.querySelector('.view[data-view="focus"]');
function finish() {
  document.querySelector('.after-import')?.remove();
  if (shared.state?.settings) shared.state.settings.afterImport = null;
  window.pilot.saveSettings({afterImport: null}).catch(error => console.error('the list after an import was not put away', error));
}

/** The card for these ids. `hide()`: its Hide button. */
export function reconnectCard(ids, hide) {
  const card = el('section', 'card after-import'), head = el('div', 'focus-card-head'), title = el('h2', 'with-glyph'), list = el('ul', 'focus-list');
  title.append(icon('refresh'), el('span', '', word('title')));
  const away = Object.assign(el('button', 'secondary small-button', t('pagesCommon.hide')), {type: 'button'});
  away.addEventListener('click', hide);
  head.append(title, away);
  for (const id of ids) {
    const row = ROWS[id], item = el('li', `focus-item tone-${row.off ? 'neutral' : 'info'}`), body = el('div', 'focus-body'), top = el('div', 'focus-top'), actions = el('div', 'focus-actions'), name = row.name || (id === 'notion' ? storeName() : word(`${id}Title`));
    item.dataset.row = id;
    top.append(el('span', 'focus-headline', name), ...(row.off ? [pill(t('pagesCommon.off'), 'neutral', {dot: true})] : []));
    body.append(top, el('div', 'focus-meta muted small', word(rowText(id, shared.state?.settings))));
    const go = Object.assign(el('button', id === ids[0] && !row.off ? 'primary' : 'secondary', row.go()), {type: 'button'});
    go.setAttribute('aria-label', `${row.go()}: ${name}`);
    go.addEventListener('click', row.run);
    actions.append(go);
    item.append(el('span', 'focus-round', icon(row.icon)), body, actions);
    list.append(item);
  }
  card.append(head, el('p', 'muted', word('lead')), list);
  return card;
}

/** "This computer was set up from a copy": it took its own number (lib/own-install.js takeOwnNumber). */
function drawOwnNumber() {
  const was = document.querySelector('.own-number');
  if (!shared.state?.settings?.ownNumber) { was?.remove(); return; }
  const card = el('section', 'card own-number'), actions = el('div', 'focus-actions');
  const go = Object.assign(el('button', 'primary', word('ownNumberGo')), {type: 'button'}), away = Object.assign(el('button', 'secondary', t('pagesCommon.hide')), {type: 'button'});
  go.addEventListener('click', () => openSetting('notify'));
  away.addEventListener('click', () => {
    card.remove();
    shared.state.settings.ownNumber = false;
    window.pilot.saveSettings({ownNumber: false}).catch(error => console.error('the note about this computer was not put away', error));
  });
  actions.append(go, away);
  card.append(el('p', '', word('ownNumberText')), actions);
  if (was) was.replaceWith(card); else focusView().querySelector('.focus-grid').before(card);
}

const leftNow = () => {
  const {settings = {}, secrets, hasCv, aiPlanTrouble} = shared.state || {};
  return leftToReconnect({settings, secrets, hasCv, gmail: gmailConnected(), aiWorks: usingFree(settings) || (aiReady() && !aiPlanTrouble), notion: inNotion() ? notionConnected() : null});
};

// The step after a new computer's sign-in: the AI is what nothing works without, so its setting opens once. The row stays on the card.
function openAiOnce() {
  const list = shared.state?.settings?.afterImport;
  if (!list?.aiStep) return;
  const open = opensAi(shared.state.settings, leftNow());
  shared.state.settings.afterImport = {...list, aiStep: false};
  window.pilot.saveSettings({afterImport: shared.state.settings.afterImport}).catch(error => console.error('the AI step was not put away', error));
  if (open) openSetting('ai');
}

/** Draws the card from what is known now, or takes it away; with nothing left it is put away for good. */
export function drawAfterImport() {
  const {settings = {}} = shared.state || {}, was = document.querySelector('.after-import'), gmail = gmailConnected();
  if (!settings.afterImport) { was?.remove(); return; }
  const ids = leftNow();
  if (!ids.length) { if (gmail === null) was?.remove(); else finish(); return; }   // Gmail not asked yet: it may still be missing
  const card = reconnectCard(ids, finish);
  if (was) was.replaceWith(card); else focusView().querySelector('.focus-grid').before(card);
}

/** Focus opened: drawn at once, then again from the app's own answers (a sign-in made in Settings since). */
async function refresh() {
  drawOwnNumber();
  if (!shared.state?.settings?.afterImport) {   // the number is taken by the running app, after the window read its state
    shared.state = await window.pilot.state();
    drawOwnNumber();
    return;
  }
  drawAfterImport();
  const [state] = await Promise.all([window.pilot.state(), refreshGmailConnection()]);
  shared.state = state;
  drawOwnNumber();
  drawAfterImport();
  openAiOnce();
}
/** Binds the card once, at start-up (app.js): drawn now and each time Focus opens. Returns nothing; a state that cannot be read is logged and leaves the card as it was. */
export function init() {
  const now = () => refresh().catch(error => console.error('the list after an import', error));
  document.addEventListener('page-opened', event => { if (event.detail === 'focus') now(); });
  now();   // Focus may be open already
}
