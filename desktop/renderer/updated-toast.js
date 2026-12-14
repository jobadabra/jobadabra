// What an update says when Focus shows no "New in this version" card (pages/whats-new.js): a toast with the version, whose step opens the version's page on the website.
// Why (owner, 14 Dec 2026: "when the users make the update, can we show them a link to the full changelog?"): a fixes-only update said nothing.
// Guard: test/unit/renderer/whats-new.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {NO_PLACE} from './targets.js';

/** Opens a version's changelog page in the browser. */
export const openPage = url => void window.pilot.openExternal(url);

/**
 * The toast's words and step, for pages/startup.js toastMessage. `update`: {version, url} (lib/just-updated.js).
 * Why it does not take the day's one unasked thing (lib/feature-hints.js): it asks nothing and points at no feature; it says what just happened to the app, once per version, and goes by itself.
 */
export const updatedToast = ({version, url}) => ({title: t('pagesDiscoveryTours.updatedTo', {version}), body: '', tone: 'good', target: NO_PLACE.app, action: {label: t('pagesDiscoveryTours.seeNew'), run: () => openPage(url)}});
/** Whether the update needs its toast: not when the card is due and will have the link. `build`: the buildState answer; a source run has no version page, so its card has no link. */
export const needsToast = (update, build) => !!update && !(update.card && build?.whatsNew);
