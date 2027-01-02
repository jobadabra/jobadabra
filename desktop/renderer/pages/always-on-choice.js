// Settings: the one Always on card where the person picks a way (owner, 4 Nov 2026). It sits above the GitHub card (connections.js) and the "our servers" card (hosted.js)
// and shows only the picked way's card under it, so Settings reads as one card. Nothing turns off by itself: the card says what is running and where to turn it off.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill, tile, choiceCards} from '../components.js';
import {icon} from '../icons.js';
import {plainError} from '../run-warnings.js';
import {$, show} from './core.js';
import {shared} from './shared.js';
import {beforeOpen} from './open-hooks.js';
import {setWay} from './always-on-test.js';
import {openProtect} from './always-on-protect.js';
import {NOTE as PRIVACY, LINK as PRIVACY_LINK} from '../always-on-protect-words.js';
import {NAME, LEAD, choices, oursPickable, pill as statePill, runningNow, startWay, notice, unknown, dataRow, ticked, ownBlocked} from '../always-on-choice-words.js';

const CARDS = {ours: 'setting-hosted', own: 'setting-cloud'};
let picked = '', lastNow;
let keyStep = null;   // getting the free key for "on our servers": {error: ''} while it runs, {error} after a failure, else null

const nowRunning = () => runningNow(shared);
// This install holds the in-house key our servers need. Unknown (not loaded yet) counts as yes, so the card is not wrong for a moment.
const canRun = () => shared.hosted?.canRun !== false || shared.hosted?.available === false;   // available:false is the demo, which pretends
const canGetKey = () => !canRun() && !!shared.hosted?.canGetKey;
const siteOpen = () => shared.hosted?.open !== false;
// The way that runs now stays pickable whatever open/canRun say (#3158).
const oursReachable = () => oursPickable({open: siteOpen(), canRun: canRun(), canGetKey: canGetKey(), now: nowRunning()});

/** Show one way: its card under the choice, the other hidden. A way that is not open yet cannot be picked, unless it is what runs now (#3158: it is where Always on is turned off).
 *  "Ours" with no key here gets the free key first, then shows the card (owner, 13 Dec 2026: one click, no pop-up); the returned promise ends when that is done. */
const store = () => shared.state?.settings?.store;
export function pick(way) {
  // With the data on our servers the own way is shown only while it still runs: it reads Notion.
  if (store() === 'server' && !['own', 'both'].includes(nowRunning())) way = 'ours';
  else if (way === 'ours' && !oursReachable()) way = 'own';
  if (way === 'ours' && !['ours', 'both'].includes(nowRunning()) && canGetKey()) return fetchKey();
  keyStep = null;
  picked = way;
  draw();
}

// The person's own press on a way: Connections then lists what that way needs (services-list.js ownAccounts). A link that only opens the card calls pick(), which is no choice.
function choose(way) {
  shared.alwaysOnWay = way;
  window.dispatchEvent(new Event('always-on-way'));
  return pick(way);
}

// The free key, then the card. A failure leaves the picked way as it was and says why, with Retry. Another pick meanwhile wins: the key is kept, the view does not move.
async function fetchKey() {
  if (keyStep && !keyStep.error) return;   // already asking
  const step = keyStep = {error: ''};
  draw();
  const got = await window.pilot.hostedKey().catch(() => null);
  if (got?.ok) shared.hosted = {...shared.hosted, canRun: true, canGetKey: false, open: got.open};
  if (keyStep === step) {
    keyStep = got?.ok ? null : {error: got?.error || t('helperMore.hostedFailed')};
    if (got?.ok) picked = 'ours';   // draw() goes back to their own accounts when our servers turn out not to be open yet
  }
  draw();
}

/** Mount the card once, above the GitHub card. */
export function mountChoice() {
  if ($('setting-always-on') || !$('setting-cloud')) return;
  const card = el('div', 'setting panel aon-chooser'); card.id = 'setting-always-on';
  const head = el('div', 'summary-head'), state = el('span'); state.id = 'aon-choice-pill';
  head.append(icon('refresh'), el('h3', '', NAME), state);
  const group = el('div'); group.id = 'aon-choices';
  const note = el('p', 'muted small'); note.id = 'aon-choice-note';
  const keyRow = el('div', 'aon-key-step'), keyText = el('p', 'message'), retry = el('button', 'secondary', t('pagesCommon.retry'));
  keyRow.id = 'aon-key-step'; keyText.setAttribute('role', 'status'); retry.id = 'aon-key-retry'; retry.type = 'button'; retry.addEventListener('click', () => pick('ours'));
  keyRow.append(keyText, retry);
  // The privacy line shows while "on our servers" is the picked way; its button only while that way is running (owner, 5 Nov 2026: the popup opens "when the user activates this option").
  const privacy = el('div', 'aon-privacy'), line = el('p', 'muted small', PRIVACY), more = el('button', 'secondary with-icon', icon('shield'));
  privacy.id = 'aon-privacy'; more.id = 'aon-protect-open'; more.type = 'button'; more.append(PRIVACY_LINK); more.addEventListener('click', openProtect);
  privacy.append(line, more);
  // Where the data is, always there. #hosted-move and #hosted-move-line stay empty for the move to our servers (a later button and its progress); empty = not shown.
  const data = el('div', 'aon-row aon-stack aon-data'), text = el('div', 'aon-text'), title = el('div', 'aon-title'), badge = el('span'), where = el('p', 'muted small');
  const move = el('div', 'aon-actions'), moveLine = el('p', 'muted small');
  data.id = 'aon-data'; badge.id = 'aon-data-pill'; where.id = 'aon-data-line'; move.id = 'hosted-move'; moveLine.id = 'hosted-move-line';
  title.append(el('b', '', t('helperMore.dataTitle')), badge); text.append(title, where, moveLine); data.append(tile('database'), text, move);
  // #account-devices: for the list that comes next; empty = not shown.
  const devices = el('div'); devices.id = 'account-devices';
  card.append(head, el('p', 'muted panel-lead', LEAD), data, devices, group, keyRow, note, privacy);
  $('setting-cloud').before(card);
  beforeOpen.cloud = () => pick('own');
  beforeOpen.hosted = () => pick('ours');
  beforeOpen['tg-cloud'] = () => pick('own');   // the Telegram buttons row lives inside the GitHub way's card
  draw();
}

/** Draw the card from the current state (called after the GitHub or hosted state changes). */
export function draw() {
  if (!$('setting-always-on')) return;
  const now = nowRunning();
  if (!picked || (picked === 'ours' && !oursReachable())) picked = startWay({now, open: siteOpen() && canRun(), store: store()});
  if (now !== lastNow) { if (now && now !== 'both') picked = now; lastNow = now; }   // the view follows what starts running
  $('aon-choice-pill').replaceChildren(...(unknown(shared) ? [] : [pill(...statePill(now, shared.hosted?.schedule?.state === 'paused'), {dot: true})]));
  $('aon-choices').replaceChildren(choiceCards(choices({open: siteOpen(), canRun: canRun(), canGetKey: canGetKey(), now, store: store()}), {selected: unknown(shared) ? [] : ticked(now), opened: picked, onPick: choose, label: NAME}));
  const data = dataRow({store: store(), now, paused: shared.hosted?.schedule?.state === 'paused', unsure: unknown(shared)});
  $('aon-data-pill').replaceChildren(pill(data.badge, 'neutral'));
  $('aon-data-line').textContent = data.line;
  $('aon-choice-note').textContent = notice({now, picked});
  show($('aon-choice-note'), !!notice({now, picked}));
  show($('aon-key-step'), !!keyStep); show($('aon-key-retry'), !!keyStep?.error);
  const keyText = $('aon-key-step').querySelector('.message');
  keyText.className = keyStep?.error ? 'message error' : 'message';
  keyText.textContent = keyStep ? plainError(keyStep.error) || t('helperMore.gettingKey') : '';
  show($('aon-privacy'), picked === 'ours');
  show($('aon-protect-open'), now === 'ours' || now === 'both');   // hostedSearch.on: the way that runs on our servers
  const alt = $('aon-key-alt');
  if (alt) alt.hidden = alt.dataset.need !== '1' || !oursReachable();   // "no key? use our servers" only while our servers can take it
  for (const [way, id] of Object.entries(CARDS)) {
    const node = $(id);
    if (!node) continue;
    node.classList.add('aon-way');
    node.hidden = way !== picked || (way === 'own' && ownBlocked({now, picked}));   // nothing to set up while our servers run it
  }
  placeTest();
}

// The Test row is one node that sits at the end of the picked way's card (owner, 4 Nov 2026: the test button is for "our servers" and for "own accounts"), so it is never twice in the page.
function placeTest() {
  const row = $('aon-test'), card = $(CARDS[picked]);
  if (!row || !card) return;
  if (picked === 'own') { const before = $('tg-cloud'); if (row.nextElementSibling !== before) before.before(row); }
  else if (row.parentElement !== card) card.append(row);
  setWay(picked);
}
