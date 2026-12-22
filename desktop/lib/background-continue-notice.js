// The toast at a start that continued unfinished applications (lib/background-continue.js), with "Stop all" (renderer/pages/startup.js runs the app's Stop).
// Owner, 19 Dec 2026, on its picture: "Yes, ship it (Recommended)".
import {t} from '../i18n/quit-popup.js';

/** Tells the window that `count` applications go on; nothing for none. `one`: the session, when there is only one (A197). -> whether it was told. */
export function tellContinuing(count, toWindow, one = '') {
  if (!(count > 0)) return false;
  toWindow('toast', {title: t('quitPopup.continuing', {count}), body: t('quitPopup.continuingText'), notice: true, kept: true, stopAll: true, target: {view: 'sessions', ...(one ? {session: one} : {})}, tone: 'info'});
  return true;
}
