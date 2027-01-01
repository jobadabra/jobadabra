// Asked before anything that deletes on our servers: while the data is kept there, says so with the way back, and the delete is not asked about at all. Guard: test/unit/renderer/store-kept.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {askConsent} from './consent-ask.js';

/** `title`: the action the person pressed. -> whether it was answered here, so the action must not go on. The way back is the card's own button (renderer/move-data.js). */
export async function saidKeptThere(title, {pilot = window.pilot, ask = askConsent, find = id => document.getElementById(id)} = {}) {
  const state = await pilot.serverDataKept?.().catch(() => '');
  if (!state) return false;
  const press = find('hosted-move')?.querySelector('button');
  const yes = press?.textContent || '';   // no button on the card (signed out): the sentence alone
  if (await ask({title, text: t(state === 'moving' ? 'pagesMoveData.keptMoving' : 'pagesMoveData.keptMoved'), yes, no: t('pagesCommon.close'), even: true}) === true) press?.click();
  return true;
}
