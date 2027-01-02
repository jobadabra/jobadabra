// The account sign-in, in the Always on card's `#account-devices` spot (renderer/pages/always-on-choice.js; empty = hidden). Signed in: each device with its name,
// its dates and Sign out. Not signed in, and only when our servers offer it (they do for nobody yet): an e-mail, then the mailed code. lib/account-devices-handlers.js answers. Guard: test/unit/renderer/account-devices.test.js.
import {plainError} from './run-warnings.js';
import '../i18n/account-devices.js';
import '../i18n/screens-pages.js';
import {syncLines} from './account-sync.js';
import {date} from '../i18n/format.js';
import {t} from '../i18n/index.js';
import {el, pill, tile} from './components.js';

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

/** The sign-in form: the address, Send code, then the code and Sign in. `signIn(step, body)` answers as the accountSignIn IPC; `done()` draws the list. */
export function signInForm(signIn, done) {
  const box = el('div', 'aon-signin'), said = el('p', 'small'), fields = el('div', 'aon-signin-fields');
  const email = el('input'), code = el('input'), send = el('button', 'secondary', t('pagesPlans.sendCode')), check = el('button', 'primary', t('accountDevices.signIn'));
  Object.assign(email, {type: 'email', placeholder: t('accountDevices.email'), autocomplete: 'email'});
  Object.assign(code, {type: 'text', placeholder: t('pagesPlans.sixDigit'), maxLength: 7, autocomplete: 'one-time-code', inputMode: 'numeric'});
  code.hidden = check.hidden = true;
  send.type = check.type = 'button';
  said.setAttribute('role', 'status');
  let asked = '';
  const refused = answer => {
    said.textContent = [plainError(answer.message), ...(answer.devices || []).map(each => each.name)].join(' · ');
  };
  send.addEventListener('click', async () => {
    send.disabled = true;
    said.textContent = t('pagesPlans.sendingCode');
    const answer = await signIn('start', {email: email.value});
    send.disabled = false;
    if (!answer.ok) return refused(answer);
    asked = answer.ask;
    code.hidden = check.hidden = false;
    box.dataset.codeSent = '1';
    said.textContent = t('accountDevices.codeSent', {minutes: answer.minutes || 10});
  });
  check.addEventListener('click', async () => {
    check.disabled = true;
    const answer = await signIn('verify', {email: email.value, code: code.value, ask: asked});
    check.disabled = false;
    if (answer.ok) return done();
    return refused(answer);
  });
  fields.append(email, send, code, check);
  box.append(el('b', '', t('accountDevices.formTitle')), el('p', 'muted small', t('accountDevices.formLead')), fields, said);
  return box;
}

/** The block for what `accountDevices` answered, or null when there is nothing to show. `sign(id, button)` signs one out. */
export function devicesBlock(state, sign, note = '', form = null, changes = {}) {
  const offered = !state?.signedIn && state?.offered && form;
  if (!state?.signedIn && !offered && !note) return null;
  const block = el('div', 'aon-devices');
  if (offered) block.append(form);
  block.append(...syncLines(state?.sync, changes));
  if (state?.signedIn) {
    block.append(el('b', '', t('accountDevices.title')), el('p', 'muted small', state.ok ? t('accountDevices.lead') : t('accountDevices.loadFailed')), ...state.devices.map(device => row(device, sign)));
  }
  if (note) block.append(el('p', 'small', plainError(note)));
  return block;
}

/** Whether the person is between Send code and Sign in: the form then stays as it is. */
export const signInWaits = (doc = document) => doc.getElementById('account-devices')?.querySelector('.aon-signin')?.dataset.codeSent === '1';

const signedInAt = new WeakMap();   // per page: whether it was signed in when last drawn

/** Draws the list into its spot and draws it again after each sign-out. Without the spot, or signed out, nothing shows. */
export async function mountDevices(doc = document, pilot = globalThis.window?.pilot, note = '') {
  const spot = doc.getElementById('account-devices');
  if (!spot) return;
  const sign = async (id, button) => {
    button.disabled = true;
    const done = await pilot.accountDeviceSignOut(id).catch(() => ({ok: false, message: t('accountDevices.signOutFailed')}));
    if (done.cancelled) button.disabled = false;
    else await mountDevices(doc, pilot, done.message || '');
  };
  const form = signInForm((step, body) => pilot.accountSignIn(step, body).catch(() => ({ok: false, message: t('accountDevices.offline')})), () => mountDevices(doc, pilot));
  const changes = {list: () => pilot.accountRefused().catch(() => []), act: async (id, what, button) => {
    button.disabled = true;
    const answer = await pilot.accountRefusedAct(id, what).catch(() => ({ok: false, message: t('accountDevices.offline')}));
    if (answer.cancelled) { button.disabled = false; return; }
    await mountDevices(doc, pilot, answer.message || '');
  }};
  const state = await pilot?.accountDevices?.().catch(() => null);
  const block = devicesBlock(state, sign, note, form, changes);
  spot.replaceChildren(...(block ? [block] : []));
  if (!state) return;
  const was = signedInAt.get(doc);
  signedInAt.set(doc, state.signedIn);
  if (was !== undefined && was !== state.signedIn) doc.dispatchEvent(new Event('signin-changed'));   // what depends on the sign-in draws itself again (move-data.js)
}
