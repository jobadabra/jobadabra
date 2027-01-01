// The signed-in devices, in the Always on card's `#account-devices` spot (renderer/pages/always-on-choice.js; empty = hidden): each with its name, when it was added and last used, and Sign out. Shown only on a computer that is
// signed in to the account; no such sign-in exists for anyone yet. lib/account-devices-handlers.js answers. Guard: test/unit/renderer/account-devices.test.js.
import '../i18n/account-devices.js';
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

/** The block for what `accountDevices` answered, or null when this computer is not signed in. `sign(id, button)` signs one out. */
export function devicesBlock(state, sign, note = '') {
  if (!state?.signedIn && !note) return null;
  const block = el('div', 'aon-devices');
  if (state?.signedIn) {
    block.append(el('b', '', t('accountDevices.title')), el('p', 'muted small', state.ok ? t('accountDevices.lead') : t('accountDevices.loadFailed')), ...state.devices.map(device => row(device, sign)));
  }
  if (note) block.append(el('p', 'small', note));
  return block;
}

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
  const block = devicesBlock(await pilot?.accountDevices?.().catch(() => null), sign, note);
  spot.replaceChildren(...(block ? [block] : []));
}
