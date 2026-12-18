// The words and the button for a Chrome extension older than the app (lib/extension-update.js decides the state). Free of the DOM: the Settings card and the Jobs bar draw from it.
// Guard: desktop/test/unit/extension/extension-update.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';

const STANDING = {current: 'upToDate', update: 'available', reload: 'available', 'on-way': 'onWay', 'next-stable': 'nextStable'};
/** The version as the settings rows show it: "v0.9.786 · up to date"; the version alone when its standing is not known, '' without one. standing: lib/extension-update.js. */
export const versionWords = (version, standing) => (version ? `v${version}${STANDING[standing] ? ` · ${t(`pagesExtensionUpdate.${STANDING[standing]}`)}` : ''}` : '');

/**
 * The state pill's colour for a connected extension (extensionFrom's state): '' green, 'warn' behind with something to press, 'info' behind while the store has no update yet. Every pill asks this one (stateLine's tone).
 * Why (13 Dec 2026, owner, on a green "update available": "if it's in this state, it should be a different color").
 */
export const standingTone = ({on, standing}) => (on && {update: 'warn', reload: 'warn', 'on-way': 'info', 'next-stable': 'info'}[standing]) || '';

/** The card's line under the state: the store's version, '' when it is not known. */
export const newestWords = version => (version ? t('pagesExtensionUpdate.newest', {version}) : '');

/** Is the pop-up due? view: updateView's; shown: the `key` it was last shown for. Once for each version to update to, only where there is something to press. */
export const popUpDue = (view, shown) => !!view?.button && view.key !== shown;

/** update: {state, version, target}. -> {title, step, still, button, short, key (which update this is about)} or null when there is nothing to say; no button and no short (the Jobs bar's words) while the store has no newer version. */
export function updateView(update) {
  if (!update?.state) return null;
  const {state, version, target} = update, still = t('pagesExtensionUpdate.still');
  // A beta's newer extension (lib/extension-update.js 'next-stable'): it comes with the next stable release; nothing to press, the one in the store fills forms (still says so).
  if (state === 'next-stable') return {title: t('pagesExtensionUpdate.nextStableTitle', {target: update.ahead}), step: t('pagesExtensionUpdate.nextStableStep', {version}), still, button: '', short: ''};
  if (state === 'on-way') return {title: t('pagesExtensionUpdate.onWayTitle'), step: t('pagesExtensionUpdate.onWayStep', {version}), still, button: '', short: ''};
  return {title: t('pagesExtensionUpdate.title', {version, target}), step: t(state === 'reload' ? 'pagesExtensionUpdate.reloadStep' : 'pagesExtensionUpdate.updateStep'), still,
    button: t('pagesExtensionUpdate.button'), short: t('pagesExtensionUpdate.short'), key: `${version} ${target}`};
}
