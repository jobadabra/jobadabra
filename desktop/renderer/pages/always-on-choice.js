// Settings → Automation → "When your Mac is off": the parts of the one card (owner, 4 Nov 2026; 2 Jan 2027: one topic a card). Our servers' part (hosted.js) or the GitHub part (connections.js) shows, what is rarely needed
// is under "More", and what removes data stands last. Nothing turns off by itself: the card says what is running and where to turn it off.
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
import {NAME as TEST} from '../always-on-test-words.js';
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

// "More": what is rarely needed, folded. Its line names what is in it.
function foldOf(...inside) {
  const fold = el('details', 'aon-more'), top = el('summary'), names = el('span', 'muted');
  fold.id = 'aon-more'; names.id = 'aon-more-names';
  top.append(icon('chevron'), el('b', '', t('pagesSettingsPlaces.more')), ' ', names);   // the space is for a screen reader
  fold.append(top, ...inside);
  return fold;
}

/** Mount the parts of "When your Mac is off" once, around the GitHub part (index.html) and our servers' part (hosted.js). The server part comes first: most people use it. */
export function mountChoice() {
  const cloud = $('setting-cloud');
  if ($('aon-choices') || !cloud) return;
  const group = el('div'); group.id = 'aon-choices';
  const note = el('p', 'muted small'); note.id = 'aon-choice-note';
  const keyRow = el('div', 'aon-key-step'), keyText = el('p', 'message'), retry = el('button', 'secondary', t('pagesCommon.retry'));
  keyRow.id = 'aon-key-step'; keyText.setAttribute('role', 'status'); retry.id = 'aon-key-retry'; retry.type = 'button'; retry.addEventListener('click', () => pick('ours'));
  keyRow.append(keyText, retry);
  // The privacy line shows while "on our servers" is the picked way; its button only while that way is running (owner, 5 Nov 2026: the popup opens "when the user activates this option").
  const privacy = el('div', 'aon-row'), text = el('div', 'aon-text'), actions = el('div', 'aon-actions'), more = el('button', 'secondary', PRIVACY_LINK);
  privacy.id = 'aon-privacy'; more.id = 'aon-protect-open'; more.type = 'button'; more.addEventListener('click', openProtect);
  text.append(el('b', '', t('pagesSettingsPlaces.profile')), el('p', 'muted small', PRIVACY)); actions.append(more);
  privacy.append(tile('shield', 'neutral'), text, actions);
  const ways = el('div', 'aon-ways'); ways.id = 'aon-ways';
  ways.append(el('p', 'muted small', LEAD), group, note);
  const mail = $('hosted-email-row'), apart = $('hosted-apart'), ours = el('div'), fold = foldOf(ways, ours);
  ours.id = 'aon-more-ours'; if (mail) ours.append(mail);   // the address and the device-only rows of our servers: the own way has its own rows above
  cloud.before(keyRow);
  ($('setting-hosted') || cloud).after(privacy, fold, ...(apart ? [apart] : []));
  beforeOpen.cloud = () => pick('own');
  beforeOpen.hosted = beforeOpen['hosted-apart'] = () => pick('ours');
  beforeOpen['tg-cloud'] = () => pick('own');   // the Telegram buttons row lives inside the GitHub way's part
  draw();
}

// The two ways and the sentence about them. -> whether the person's own accounts can still be picked: once the data is on our servers there is one way, and nothing to pick.
function drawWays(now) {
  const ways = choices({open: siteOpen(), canRun: canRun(), canGetKey: canGetKey(), now, store: store()}), told = notice({now, picked});
  $('aon-choices').replaceChildren(choiceCards(ways, {selected: unknown(shared) ? [] : ticked(now), opened: picked, onPick: choose, label: NAME}));
  if (told && told !== $('aon-choice-note').textContent) $('aon-more').open = true;   // a new sentence about the two ways is never left folded away
  $('aon-choice-note').textContent = told;
  show($('aon-choice-note'), !!told); show($('aon-ways'), ways.length > 1 || !!told);
  return ways.some(way => way.id === 'own');
}

function drawKeyStep() {
  show($('aon-key-step'), !!keyStep); show($('aon-key-retry'), !!keyStep?.error);
  const keyText = $('aon-key-step').querySelector('.message');
  keyText.className = keyStep?.error ? 'message error' : 'message';
  keyText.textContent = keyStep ? plainError(keyStep.error) || t('helperMore.gettingKey') : '';
}

/** Draw the card from the current state (called after the GitHub or hosted state changes). */
export function draw() {
  if (!$('aon-choices')) return;
  const now = nowRunning();
  if (!picked || (picked === 'ours' && !oursReachable())) picked = startWay({now, open: siteOpen() && canRun(), store: store()});
  if (now !== lastNow) { if (now && now !== 'both') picked = now; lastNow = now; }   // the view follows what starts running
  $('aon-choice-pill')?.replaceChildren(...(unknown(shared) ? [] : [pill(...statePill(now, shared.hosted?.schedule?.state === 'paused'), {dot: true})]));
  const ownToo = drawWays(now);
  // What searches now, on the card that says where the data is (Settings → Data & backup; its badge: data.js).
  const {line} = dataRow({store: store(), now, paused: shared.hosted?.schedule?.state === 'paused', unsure: unknown(shared)});
  if ($('aon-data-line')) { $('aon-data-line').textContent = line; show($('aon-data-line'), !!line); }
  drawKeyStep();
  const shown = ownBlocked({now, picked}) ? 'ours' : picked;   // nothing to set up in the own way while our servers run it: what runs stays in view
  show($('aon-privacy'), shown === 'ours'); show($('aon-more-ours'), shown === 'ours');
  if ($('hosted-apart')) show($('hosted-apart'), shown === 'ours');
  if ($('run-mode-text')) show($('run-mode-text'), now !== 'ours');   // our servers' own line says it, with the next search
  $('aon-more-names').textContent = (shown === 'ours' ? [TEST, ...(ownToo ? [t('helperMore.onOwnAccounts')] : []), t('pagesPlans.changeEmail'), t('helperMore.deviceOnlyPill')] : [t('helperMore.onOurServers')]).join(' · ');
  show($('aon-protect-open'), now === 'ours' || now === 'both');   // hostedSearch.on: the way that runs on our servers
  const alt = $('aon-key-alt');
  if (alt) alt.hidden = alt.dataset.need !== '1' || !oursReachable();   // "no key? use our servers" only while our servers can take it
  for (const [way, id] of Object.entries(CARDS)) {
    const node = $(id);
    if (!node) continue;
    node.hidden = way !== shown;
  }
  placeTest(shown);
}

// The Test row is one node: under "More" for our servers, in the own way's part when that one is picked (owner, 4 Nov 2026: the test button is for "our servers" and for "own accounts"), so it is never twice in the page.
function placeTest(way) {
  const row = $('aon-test');
  if (!row) return;
  if (way === 'own') { const before = $('tg-cloud'); if (row.nextElementSibling !== before) before.before(row); }
  else if (row.parentElement !== $('aon-more')) $('aon-ways').before(row);
  setWay(way);
}
