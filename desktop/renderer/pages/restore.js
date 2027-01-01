// "Restore from Always on": the email, the code, what was found, Restore; and the question before a copy on our servers is replaced. The app's half: lib/restore.js; the owner approved the screens on 30 Dec 2026.
// One dialog, one step at a time: each step draws its title, lines and buttons, and says a refusal in its own line. Until Restore is pressed nothing on this computer changes. Guard: test/unit/renderer/restore.test.js.
import '../../i18n/screens-pages.js';
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {el, pill, tile} from '../components.js';
import {shortDay} from '../date.js';
import {notionConnected} from './notion-connect.js';
import {settingMailed} from '../setting-save.js';
import {inNotion, storeName} from '../store-words.js';
import {NO_PLACE} from '../targets.js';
import {shared} from './shared.js';

const word = (key, values) => t(`pagesRestore.${key}`, values);
let dialog = null, email = '', code = '', settle = null, turn = 0;   // turn: an answer that comes after the dialog moved on or closed is dropped
const failed = () => ({ok: false, reason: 'offline'});

function button(label, kind, run) {
  const made = Object.assign(el('button', kind, label), {type: 'button'});
  made.addEventListener('click', run);
  return made;
}
/** One step: `parts` under the title and lead, the buttons in the footer (the last one is the primary). */
function step(id, {title, lead = '', parts = [], actions}) {
  turn++;
  const foot = el('div', 'dialog-foot'), said = el('p', 'message'), head = el('h2', '', title);
  said.setAttribute('role', 'alert');
  head.id = 'restore-title';
  foot.append(...actions);
  dialog.dataset.step = id;
  dialog.replaceChildren(head, ...(lead ? [el('p', 'dialog-lead', lead)] : []), ...parts, said, foot);
  dialog.querySelector('input:not([type="checkbox"])')?.focus();
}
const say = answer => { dialog.querySelector('.message').className = 'message error'; dialog.querySelector('.message').textContent = word(answer.reason || 'offline', {left: answer.left ?? 0}); };

/** Runs one call with the step's buttons off. -> its answer, or null when the dialog moved on meanwhile. */
async function wait(work) {
  const mine = turn, buttons = [...dialog.querySelectorAll('.dialog-foot button')].filter(one => !one.disabled);
  dialog.querySelector('.message').textContent = '';
  for (const one of buttons) one.disabled = true;
  const answer = await work().catch(failed);
  if (mine !== turn) return null;
  for (const one of buttons) one.disabled = false;
  return answer;
}
function field(id, label, attributes, onEnter) {
  const box = el('div', 'step-field'), name = el('label', '', label), input = Object.assign(el('input'), {id, ...attributes});
  name.htmlFor = id;
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); onEnter(); } });
  box.append(name, input);
  return box;
}
const cancel = () => button(t('pagesCommon.cancel'), 'secondary', () => dialog.close());

function askEmail() {
  const send = async () => {
    email = dialog.querySelector('#restore-email').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say({reason: 'bad_address'});
    const answer = await wait(() => window.pilot.restoreStart(email));
    if (answer) answer.ok ? askCode() : say(answer);
  };
  step('email', {title: word('title'), lead: word('emailLead'), parts: [field('restore-email', t('pagesCommon.email'), {type: 'email', autocomplete: 'email', value: email}, send), el('p', 'muted small restore-hint', word('emailNote'))],
    actions: [cancel(), button(word('sendCode'), 'primary', send)]});
}

async function check(stop = null) {
  const answer = await wait(() => window.pilot.restoreVerify({email, code, stop}));
  if (!answer) return;
  if (answer.choose) return askWhich(answer.choose.installs);
  if (answer.reason === 'later') return tryAgain();
  if (answer.ok) return answer.found ? showFound(answer.found) : showNothing();
  if (dialog.dataset.step !== 'code') askCode();   // the code ran out while the person chose
  say(answer);
}
function askCode() {
  const go = () => { code = dialog.querySelector('#restore-code').value; check(); };
  const again = button(t('screenStaticAutomation.notifyCodeAgain'), 'secondary', async () => { const answer = await wait(() => window.pilot.restoreStart(email)); if (answer && !answer.ok) say(answer); else if (answer) settingMailed(answer, {look: t('pagesStrategy.sentCode'), target: NO_PLACE.itself}); });
  step('code', {title: word('codeTitle'), lead: word('codeLead', {email}), parts: [field('restore-code', t('screenStaticAutomation.notifyCode'), {inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 9, placeholder: '123456'}, go), el('p', 'muted small restore-hint', word('codeNote'))],
    actions: [button(t('screenCommon.back'), 'secondary', askEmail), again, button(t('screenCommon.continue'), 'primary', go)]});
}

// A full account: the computers on it, with a tick for each one to take off. Nothing is taken off unasked.
function askWhich(installs) {
  const rows = el('div', 'restore-which'), go = button(word('chooseGo'), 'primary', () => check(ticked()));
  const ticked = () => [...rows.querySelectorAll('input')].filter(box => box.checked).map(box => box.value);
  for (const {id, profile, computer, lastSeen} of installs) {
    const row = el('label', 'check-row'), box = Object.assign(el('input'), {type: 'checkbox', value: id}), words = el('span'), day = shortDay(lastSeen);
    box.addEventListener('change', () => { go.disabled = !ticked().length; });
    words.append(el('b', '', computer || word('noticeUnknown')), el('span', 'muted small', [profile, day && t('helperState.otherSeen', {day})].filter(Boolean).join(' · ')));
    row.append(box, words);
    rows.append(row);
  }
  go.disabled = true;
  step('choose', {title: word('chooseTitle'), lead: word('chooseLead'), parts: [rows], actions: [cancel(), go]});
}

function row(icon, title, text, mark) {
  const item = el('li', 'restore-row'), words = el('span', 'restore-words');
  words.append(el('b', '', title), ...(text ? [el('span', 'muted small', text)] : []));
  item.append(tile(icon, mark.tone), words, pill(mark.text, mark.tone));
  return item;
}
/** What came back and what does not, before anything is written. */
function showFound(found) {
  const list = el('ul', 'restore-list'), ready = {text: word('ready'), tone: 'good'}, none = {text: word('notHere'), tone: 'neutral'}, notion = inNotion() && notionConnected(), day = shortDay(found.copiedAt), own = !found.profile ? none : notion ? {text: storeName(), tone: 'neutral'} : ready;
  list.append(row('user', word('profile'), '', own), row('search', word('search'), word('searchText', found), own),
    row('briefcase', word('jobs'), '', {text: String(found.jobs), tone: found.jobs ? 'good' : 'neutral'}), row('file', word('missing'), word('missingText'), none));
  const note = notion ? word('notionKeeps', {store: storeName()}) : shared.state?.settings?.setupDone ? word('replaces') : '';
  step('found', {title: word('foundTitle'), lead: day ? word('foundLead', {date: day}) : '', parts: [list, ...(note ? [el('p', 'muted small restore-hint', note)] : [])], actions: [cancel(), button(word('restore'), 'primary', () => restore(found))]});
}
async function restore(found) {
  step('working', {title: word('restoring'), parts: [Object.assign(el('span', 'spinner'), {ariaHidden: 'true'})], actions: []});
  const done = await window.pilot.restoreApply().catch(failed);
  if (done.ok) { location.reload(); return; }   // the window starts again on the restored data, at Focus, with the list of what to reconnect (pages/after-import.js)
  if (done.reason === 'expired') askEmail(); else showFound(found);
  say(done);
}
function tryAgain() {
  step('later', {title: word('title'), actions: [cancel(), button(word('again'), 'primary', async () => {
    const answer = await wait(() => window.pilot.restoreTake(email));
    if (!answer) return;
    if (answer.ok) return answer.found ? showFound(answer.found) : showNothing();
    if (answer.reason === 'expired') askCode();
    say(answer);
  })]});
  say({reason: 'later'});
}
function showNothing() { step('nothing', {title: word('nothingTitle'), lead: word('nothing', {email}), actions: [button(word('close'), 'primary', () => dialog.close())]}); }

function build() {
  if (dialog) return;
  dialog = el('dialog', 'save-dialog panel-dialog restore-dialog');
  dialog.setAttribute('aria-labelledby', 'restore-title');
  dialog.addEventListener('cancel', event => { if (dialog.dataset.step === 'working') event.preventDefault(); });   // being written: Esc and a click outside wait
  dialog.addEventListener('close', () => { turn++; code = ''; window.pilot.restoreDrop().catch(() => {}); settle?.('cancel'); settle = null; });
  document.body.append(dialog);
}

/** Opens at the email step. `address`: one known already. */
export function openRestore(address = '') {
  build();
  email = address;
  askEmail();
  if (!dialog.open) dialog.showModal();
}

/** "Restore your profile, or replace it?", before Always on here would write over the copy of another computer. `restore: false`: our servers cannot give it back now, so only "Replace it" or "Not now". -> 'replace', 'restore' (the restore is open then) or 'cancel'. */
export function askStored({restore: can = true} = {}) {
  build();
  return new Promise(resolve => {
    settle = resolve;
    const pick = answer => { settle = null; resolve(answer); };
    const replace = button(word('replace'), 'danger-outline', () => { pick('replace'); dialog.close(); }), hint = key => el('p', 'muted small restore-hint', word(key));
    if (can) step('stored', {title: word('storedTitle'), lead: word('storedLead'), parts: [hint('storedNote')], actions: [cancel(), replace, button(word('restore'), 'primary', () => { pick('restore'); openRestore(); })]});
    else step('stored', {title: word('storedOnlyTitle'), lead: word('storedLead'), parts: [hint('storedNote'), hint('storedOnlyKeep')], actions: [replace, button(t('pagesCommon.notNow'), 'primary', () => dialog.close())]});
    if (!dialog.open) dialog.showModal();
  });
}

/** Binds Welcome's button once at start, and shows it when the site offers the restore. */
export async function init() {
  const open = document.getElementById('welcome-restore');
  if (!open) return;
  open.addEventListener('click', () => openRestore());
  if (await window.pilot.restoreOffered().catch(() => false)) {
    open.hidden = false;
    document.getElementById('welcome-restore-intro').textContent = t('screenWelcome.restoreEither');
  }
}
