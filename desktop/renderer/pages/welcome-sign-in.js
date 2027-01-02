// Welcome's "Sign in": a new computer reaches the account's data on our servers before any setup, with the same mailed-code form as Settings. Hidden until switched on (lib/adopt-moved.js).
// Why (2 Jan 2027): sign-in was only in Settings, which first setup hides, so an empty Mac had no way back to data already moved. Guard: test/unit/main/adopt-moved.test.js (what follows the code).
import {t} from '../../i18n/index.js';
import {signInForm} from '../account-devices.js';
import {el} from '../components.js';

function open() {
  const dialog = el('dialog', 'save-dialog panel-dialog'), foot = el('div', 'dialog-foot');
  const cancel = Object.assign(el('button', 'secondary', t('pagesCommon.cancel')), {type: 'button'});
  cancel.addEventListener('click', () => dialog.close());
  foot.append(cancel);
  dialog.append(signInForm((step, body) => window.pilot.accountSignIn(step, body).catch(() => ({ok: false, message: t('accountDevices.offline')})), () => dialog.close()), foot);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** Adds the button to Welcome's "Used Jobadabra before?" card, once at start. */
export async function init() {
  const restore = document.getElementById('welcome-restore');
  if (!restore || !await window.pilot.welcomeSignIn().catch(() => false)) return;
  const button = Object.assign(el('button', 'secondary', t('accountDevices.signIn')), {type: 'button', id: 'welcome-sign-in'});
  button.addEventListener('click', open);
  restore.before(button);
}
