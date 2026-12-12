// The words and the button for a Chrome extension older than the app (lib/extension-update.js decides the state). Free of the DOM: the Settings card and the Jobs bar draw from it.
// Guard: desktop/test/unit/extension/extension-update.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';

/** update: {state, version, target}. -> {title, step, still, button, short} or null when there is nothing to say; no button and no short (the Jobs bar's words) while the store has no newer version. */
export function updateView(update) {
  if (!update?.state) return null;
  const {state, version, target} = update, still = t('pagesExtensionUpdate.still');
  if (state === 'on-way') return {title: t('pagesExtensionUpdate.onWayTitle'), step: t('pagesExtensionUpdate.onWayStep', {version}), still, button: '', short: ''};
  return {title: t('pagesExtensionUpdate.title', {version, target}), step: t(state === 'reload' ? 'pagesExtensionUpdate.reloadStep' : 'pagesExtensionUpdate.updateStep'), still,
    button: t('pagesExtensionUpdate.button'), short: t('pagesExtensionUpdate.short')};
}
