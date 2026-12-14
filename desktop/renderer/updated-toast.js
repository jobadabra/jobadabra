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
/** One link per update, kept until the person could see it. `quiet()`: nothing may come up now (the window is hidden, a dialog is open); `hasPage()`: whether the card would have the link (a source run
 * has no version page); `toast(update)`: shows it. -> {hold(update), waits(), cardDrawn(linked), tell()}: a card due waits for Focus, any other update gets the toast; `tell` is tried again at each page and when the person is back. */
export function createUpdateNotice({quiet, hasPage, toast}) {
  let update = null;
  return {
    hold(next) { update = next || null; },
    waits: () => !!update,
    cardDrawn(linked) { if (linked) update = null; },
    async tell() {
      const now = update;
      if (!now || quiet()) return;
      if (now.card && await hasPage()) return;   // the card is still to come, on Focus
      if (update !== now) return;   // told meanwhile
      update = null;
      toast(now);
    },
  };
}
