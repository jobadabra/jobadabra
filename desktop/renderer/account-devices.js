// The account sign-in, in Settings → Data & backup's `#account-devices` spot, under the card that says where the data is (empty = hidden). Signed in: each device with its name,
// its dates and Sign out. Not signed in, and only when our servers offer it (they do for nobody yet): an e-mail, then the mailed code. lib/account-devices-handlers.js answers. Guard: test/unit/renderer/account-devices.test.js.
import {plainError} from './run-warnings.js';
import '../i18n/account-devices.js';
import '../i18n/screens-pages.js';
import {syncLines} from './account-sync.js';
import {date} from '../i18n/format.js';
import {t} from '../i18n/index.js';
import {el, pill, tile} from './components.js';
import {icon} from './icons.js';

function row(device, sign) {
  const node = el('div', 'aon-row');
  node.dataset.device = device.id;
  const text = el('div', 'aon-text'), head = el('div', 'aon-title');
  head.append(el('b', '', device.name));
  if (device.this) head.append(pill(t('accountDevices.thisComputer'), 'neutral'));
  text.append(head, el('p', 'muted small', [t('accountDevices.added', {date: date(device.added, {dateStyle: 'medium'})}), t('accountDevices.seen', {date: date(device.seen, {dateStyle: 'medium'})})].join(' · ')));
  const actions = el('div', 'aon-actions'), button = el('button', 'secondary', t('accountDevices.signOut'));
  button.type = 'button';
  button.addEventListener('click', () => sign(device.id, button));
  actions.append(button);
  node.append(tile(device.kind === 'iphone' ? 'smartphone' : 'laptop', 'neutral'), text, actions);
  return node;
}

// An iPhone allowed to use the data (a computer signed it in to nothing, so there is nothing to sign out): Manage opens Connections → iPhone's own window.
function phoneRow(phone, manage) {
  const node = el('div', 'aon-row');
  node.dataset.phone = '';
  const text = el('div', 'aon-text'), head = el('div', 'aon-title');
  head.append(el('b', '', phone.name));
  text.append(head, el('p', 'muted small', t('accountDevices.allowed', {date: date(phone.allowed, {dateStyle: 'medium'})})));
  const actions = el('div', 'aon-actions'), button = el('button', 'secondary', t('pagesCommon.manage'));
  button.type = 'button';
  button.addEventListener('click', manage);
  actions.append(button);
  node.append(tile('smartphone', 'neutral'), text, actions);
  return node;
}

const openPhone = () => import('./pages/phone-connect.js').then(page => page.openPhones());

const link = (words, press) => {
  const node = el('a', 'link', words);
  node.href = '#';
  node.addEventListener('click', event => { event.preventDefault(); press(); });
  return node;
};
const head = (glyph, title, lead) => {
  const top = el('div', 'summary-head'), words = typeof lead === 'string' ? el('span', '', lead) : lead, under = el('p', 'muted panel-lead');
  top.append(icon(glyph), el('h3', '', title));
  under.append(words);
  return [top, under];
};
const LENGTH = 6;
const digitsOf = text => String(text || '').replace(/\D/g, '').slice(0, LENGTH);

/** The six boxes of the code. They are drawn under ONE real field, so pasting the whole code, the system's "code from Mail" and a screen reader all work as in any field. `filled()`: Enter. -> {node, value(), clear(), focus()} */
function codeField(filled) {
  const node = el('div', 'code-boxes'), input = el('input'), boxes = Array.from({length: LENGTH}, () => el('span'));
  Object.assign(input, {autocomplete: 'one-time-code', inputMode: 'numeric', value: ''});
  input.setAttribute('aria-label', t('pagesPlans.sixDigit'));
  const draw = () => {
    input.value = digitsOf(input.value);   // a pasted "123 456" keeps its digits
    boxes.forEach((box, at) => { box.textContent = input.value[at] || ''; box.className = at === Math.min(input.value.length, LENGTH - 1) ? 'is-next' : ''; box.setAttribute('aria-hidden', 'true'); });
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); filled(); } });
  draw();
  node.append(input, ...boxes);
  return {node, value: () => input.value, clear: () => { input.value = ''; draw(); }, focus: () => input.focus()};
}

// "… we sent a code to <address>.": the address stands out, wherever the language puts it.
function sentTo(address) {
  const line = el('span'), [before, after = ''] = t('accountDevices.codeTo', {address: '\n'}).split('\n');
  line.append(el('span', '', before), el('b', '', address), el('span', '', after));
  return line;
}

/** The sign-in card in two steps: the address and Send code; then the six boxes and Sign in. `signIn(step, body)` answers as the accountSignIn IPC; `done()` draws the list; `known`: the address the person gave Jobadabra already. */
export function signInForm(signIn, done, known = '') {
  const box = el('div', 'setting panel aon-signin'), said = el('p', 'small aon-signin-said');
  box.id = 'setting-account';
  said.setAttribute('role', 'status');
  const email = el('input'), send = el('button', 'primary', t('pagesPlans.sendCode')), check = el('button', 'primary', t('accountDevices.signIn'));
  Object.assign(email, {type: 'email', autocomplete: 'email', value: known});
  send.type = check.type = 'button';
  let asked = '';
  const refused = answer => { said.textContent = [plainError(answer.message), ...(answer.devices || []).map(each => each.name)].join(' · '); };
  const verify = async () => {
    if (check.disabled) return;
    check.disabled = true;
    const answer = await signIn('verify', {email: email.value, code: code.value(), ask: asked});
    check.disabled = false;
    if (answer.ok) return done();
    return refused(answer);
  };
  const code = codeField(verify);
  const start = async () => {
    if (send.disabled) return;
    send.disabled = true;
    said.textContent = t('pagesPlans.sendingCode');
    const answer = await signIn('start', {email: email.value});
    send.disabled = false;
    if (!answer.ok) return refused(answer);
    asked = answer.ask;
    codeStep(answer.minutes || 10);
  };
  const addressStep = () => {
    box.dataset.codeSent = '';
    said.textContent = '';
    const label = el('label', 'aon-signin-label'), fields = el('div', 'aon-signin-fields');
    label.append(el('span', '', t('accountDevices.email')), email);
    fields.append(label, send);
    box.replaceChildren(...head('laptop', t('accountDevices.formTitle'), t('accountDevices.formLead')), fields, said);
  };
  const codeStep = minutes => {
    const first = box.dataset.codeSent !== '1', actions = el('div', 'aon-signin-actions');
    box.dataset.codeSent = '1';
    code.clear();
    said.textContent = t('accountDevices.codeValid', {minutes});
    actions.append(check, link(t('accountDevices.sendAgain'), start), link(t('accountDevices.otherAddress'), () => { addressStep(); email.focus(); }));
    if (first) box.replaceChildren(...head('mail', t('accountDevices.formTitle'), sentTo(email.value.trim())), code.node, said, actions);
    code.focus();
  };
  send.addEventListener('click', start);
  email.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); start(); } });
  addressStep();
  return box;
}

/** The card for what `accountDevices` answered, or null when there is nothing to show. `sign(id, button)` signs one out. */
export function devicesBlock(state, sign, note = '', form = null, manage = openPhone) {
  const offered = !state?.signedIn && state?.offered && form;
  if (!state?.signedIn && !offered && !note) return null;
  const block = el('div', 'aon-devices');
  if (offered) block.append(form);
  if (state?.signedIn) {
    const card = el('div', 'setting panel');
    card.id = 'setting-account';
    card.append(...head('laptop', t('accountDevices.title'), state.ok ? t('accountDevices.lead') : t('accountDevices.loadFailed')), ...state.devices.map(device => row(device, sign)), ...(state.phones || []).map(phone => phoneRow(phone, manage)));
    block.append(card);
  }
  if (note) block.append(el('p', 'small', plainError(note)));
  return block;
}

/** Whether the person is between Send code and Sign in: the form then stays as it is. */
export const signInWaits = (doc = document) => doc.getElementById('account-devices')?.querySelector('.aon-signin')?.dataset.codeSent === '1';

let addressKnown = () => '';
/** Takes how to read the address the person gave Jobadabra already (Settings → Notifications), once, from pages/hosted.js. */
export const bindAddress = read => { addressKnown = read; };

const signedInAt = new WeakMap();   // per page: whether it was signed in when last drawn

/** Draws the list into its spot and draws it again after each sign-out. Without the spot, or signed out, nothing shows. What waits or was refused is about the data, so it stands in the card that says where the data is (`#account-sync`;
 * owner's Coordinator, 2 Jan 2027: it sat between the devices), with the answer to Try again and Drop (`syncNote`). */
export async function mountDevices(doc = document, pilot = globalThis.window?.pilot, note = '', known = addressKnown, syncNote = '') {
  const spot = doc.getElementById('account-devices'), waits = doc.getElementById('account-sync');
  if (!spot) return;
  const sign = async (id, button) => {
    button.disabled = true;
    const done = await pilot.accountDeviceSignOut(id).catch(() => ({ok: false, message: t('accountDevices.signOutFailed')}));
    if (done.cancelled) button.disabled = false;
    else await mountDevices(doc, pilot, done.message || '');
  };
  const form = signInForm((step, body) => pilot.accountSignIn(step, body).catch(() => ({ok: false, message: t('accountDevices.offline')})), () => mountDevices(doc, pilot), known());
  const changes = {list: () => pilot.accountRefused().catch(() => []), act: async (id, what, button) => {
    button.disabled = true;
    const answer = await pilot.accountRefusedAct(id, what).catch(() => ({ok: false, message: t('accountDevices.offline')}));
    if (answer.cancelled) { button.disabled = false; return; }
    await mountDevices(doc, pilot, '', known, answer.message || '');
  }};
  const state = await pilot?.accountDevices?.().catch(() => null);
  const block = devicesBlock(state, sign, note, form);
  spot.replaceChildren(...(block ? [block] : []));
  waits?.replaceChildren(...(state?.signedIn ? syncLines(state.sync, changes) : []), ...(syncNote ? [el('p', 'small', plainError(syncNote))] : []));
  if (!state) return;
  const was = signedInAt.get(doc);
  signedInAt.set(doc, state.signedIn);
  if (was !== undefined && was !== state.signedIn) doc.dispatchEvent(new Event('signin-changed'));   // what depends on the sign-in draws itself again (move-data.js)
}
