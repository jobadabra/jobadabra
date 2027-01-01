// Settings → Connections → iPhone: the question, the code, the number to compare, and the list of phones, in one dialog (#phone-dialog). The rules are the app's (lib/phone-link.js); this draws its steps and passes on presses.
// Invariants: the number and Allow come together, and Allow waits until the app says the number could be read; "They don't match" is beside it, the same size; closing the dialog in any way ends the code.
// Guard: test/unit/main/phone-handlers.test.js (what the app hands it), test/unit/main/phone-link.test.js (the rules).
import {date as displayDate} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, tile} from '../components.js';
import {replacedPhone, stalePhone, view} from '../phone-view.js';
import {askPhoneCopyFrom} from '../store-consent-ask.js';
import {$} from './core.js';

const WORDS_VERSION = 1, LOOK_MS = 1600, words = (key, values) => t(`pagesPhone.${key}`, values);
const day = value => displayDate(value, {day: 'numeric', month: 'short'}), moment = value => displayDate(value, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});

/** Reads the phones from the app; tells Connections ('phones-changed') when its row changes. */
export async function refreshPhones() {
  const before = JSON.stringify(view);
  Object.assign(view, await window.pilot.phoneState());
  if (before !== JSON.stringify(view)) window.dispatchEvent(new Event('phones-changed'));
  return view;
}

const line = (text, strong = false) => { const node = el('p', 'dialog-lead'); node.append(strong ? el('b', '', text) : text); return node; };
const button = (text, kind, press) => { const node = Object.assign(el('button', kind, text), {type: 'button'}); node.addEventListener('click', press); return node; };
function draw(title, nodes, buttons) { $('phone-title').textContent = title; $('phone-step').replaceChildren(...nodes); $('phone-foot').replaceChildren(...buttons); }

/** The code as one picture: dark on white in both themes, with the quiet border a camera needs. */
function codePicture(rows) {
  const size = rows.length + 8, svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`); svg.setAttribute('class', 'phone-code'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', words('codeAlt'));
  path.setAttribute('d', rows.flatMap((row, y) => [...row].map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join(''));
  svg.append(path);
  return svg;
}

let turn = 0;   // each step that looks at the app has its own; a later step or a closed dialog ends the one before
const close = () => $('phone-dialog').close();
const ask = () => draw(words('askTitle'), [line(words('askCopy')), line(words('askWho'), true), line(words('askNot')), line(words('askEnd'))], [button(words('notNow'), 'secondary', close), button(words('agree'), 'primary', showCode)]);
const ended = kind => { turn += 1; draw(words(`${kind}Title`), [line(words(`${kind}Text`))], [button(t('pagesCommon.close'), 'secondary', close), button(words('newCode'), 'primary', showCode)]); };

async function showCode() {
  const mine = ++turn, begun = await window.pilot.phoneBegin(WORDS_VERSION).catch(() => ({ok: false}));
  if (mine !== turn) return;
  if (!begun.ok) return begun.error === 'too_many' ? showPhones() : ended('fail');
  const box = el('div', 'phone-scan'), side = el('div'), net = el('p', 'muted small');
  side.append(line(words('codeText')), net);
  box.append(codePicture(begun.code), side);
  draw(words('codeTitle'), [box], [button(t('pagesCommon.cancel'), 'secondary', close)]);
  let number = '';
  while (mine === turn) {
    const seen = await window.pilot.phoneLook().catch(() => ({step: 'offline'}));
    if (mine !== turn) return;
    net.textContent = seen.step === 'offline' ? words('waitNet') : '';
    if (seen.step === 'over' || seen.step === 'refused') return ended(seen.step);
    if (seen.step === 'number') {
      if (number !== seen.number) showNumber(seen);
      number = seen.number;
      $('phone-allow').disabled = !seen.ready;
    }
    await new Promise(resolve => setTimeout(resolve, LOOK_MS));
  }
}
function showNumber({id, number, name}) {
  const allow = Object.assign(button(words('allow'), 'primary', () => letIn(id, allow)), {id: 'phone-allow', disabled: true});
  draw(words('numberTitle'), [line(words('numberText', {phone: name})), el('p', 'phone-number', number)], [button(words('noMatch'), 'secondary', close), allow]);
}
async function letIn(id, allow) {
  turn += 1;
  allow.disabled = true;
  const done = await window.pilot.phoneAllow(id).catch(() => ({ok: false}));
  await refreshPhones().catch(() => {});
  if (!$('phone-dialog').open) return;
  if (done.ok) showPhones(done.copied ? '' : words('copyLater')); else ended(done.error === 'not shown' ? 'over' : 'fail');
}

/** "Connected 24 Dec · last seen 30 Dec, 10:00": a phone's own line, here and on its Connections row. */
export const seenLine = phone => (phone.seen ? words('seen', {day: day(phone.allowed), seen: moment(phone.seen)}) : words('connected', {day: day(phone.allowed)}));
/** Gives or takes back this phone's view of the account's copy. Giving asks the approved question again (store-consent-ask.js); taking it back needs no question. */
function readsButton(phone) {
  const press = button(words(phone.reads ? 'readsTurnOff' : 'readsTurnOn'), 'secondary', async () => {
    press.disabled = true;
    const done = phone.reads ? (await window.pilot.phoneStoreAccess(phone.id, false).catch(() => null))?.ok === true : await askPhoneCopyFrom($('phone-dialog'), phone.id, openPhones);
    await refreshPhones().catch(() => {});
    const kept = view.phones.some(one => one.id === phone.id && one.leaving);   // a "Turn off" kept for later has its own sentence (showPhones)
    showPhones(done === 'failed' || (phone.reads && !done && !kept) ? words('readsFail') : '');
  });
  return press;
}
function phoneRow(phone) {
  const row = el('div', 'service-card is-row'), text = el('span', 'service-text'), actions = el('span', 'service-actions');
  text.append(el('b', '', phone.name), el('span', 'muted small', seenLine(phone)));
  const off = button(words('disconnect'), replacedPhone(phone, view.phones) ? 'primary' : 'secondary', async () => {
    off.disabled = true;
    const done = await window.pilot.phoneDisconnect(phone.id).catch(() => ({ok: false}));
    await refreshPhones().catch(() => {});
    showPhones(done.ok && done.told ? words('gone') : done.ok ? words('telling') : words('failTitle'));
  });
  // Two buttons share one group, which takes its own line in a narrow list (components.css .service-buttons): side by side they would lie on each other.
  if (phone.reads === null || phone.reads === undefined) actions.append(off);
  else { if (phone.reads !== 'unknown') text.append(el('span', 'muted small', words(phone.reads === 'waiting' ? 'readsWaiting' : phone.reads ? 'readsOn' : 'readsOff')));   // not known: "Turn off" stays offered, and nothing says "off"
    const both = el('span', 'service-buttons'); both.append(readsButton(phone), off); actions.append(both); }
  row.append(tile('smartphone', stalePhone(phone) ? 'neutral' : 'good'), text, actions);
  return row;
}
function showPhones(said = '') {
  turn += 1;
  // A "Turn off" our site has not taken yet is kept and sent; until then the list says it is not done.
  const kept = view.phones.some(phone => phone.leaving) ? words('readsKept') : '';
  const full = view.phones.length >= view.max, note = said || (view.telling ? words('telling') : kept), list = el('div', 'service-grid is-rows');
  list.append(...view.phones.map(phoneRow));
  draw(words('phonesTitle'), [...(note ? [line(note, true)] : []), ...(view.ok ? [] : [line(words('unreadable'))]), list, ...(view.phones.length ? [line(words(full ? 'full' : 'phonesText'))] : [])],
    [button(t('pagesCommon.close'), 'secondary', close), ...(full || !view.ok ? [] : [button(words('another'), view.phones.some(phone => !stalePhone(phone)) ? 'secondary' : 'primary', view.phones.length ? showCode : ask)])]);
}

/** Opens the dialog: the question while no phone is connected, else the list. */
export async function openPhones() {
  const dialog = $('phone-dialog');
  if (dialog.open) return;
  await refreshPhones().catch(() => {});
  if (view.phones.length || view.telling || !view.ok) showPhones(); else ask();
  dialog.addEventListener('close', () => { turn += 1; window.pilot.phoneRefuse().catch(() => {}); }, {once: true});
  dialog.showModal();
}
