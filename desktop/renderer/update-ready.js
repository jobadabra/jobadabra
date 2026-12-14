// The toast that says a newer version is ready, once per version; its step opens the pop-up before the update (pages/update-dialog.js).
// Why (owner, 15 Dec 2026): a background check only lit the Update button in the menu foot, and nobody noticed. It informs, so a toast and not a pop-up.
// Guard: test/unit/renderer/update-ready.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {NO_PLACE} from './targets.js';

/** The toast's words and step, for pages/startup.js toastMessage; `open()`: shows the pop-up. */
export const readyToast = ({version}, open) => ({title: t('pagesMisc.updateIsReady', {version}), body: '', target: NO_PLACE.app, action: {label: t('pagesDiscoveryTours.seeNew'), run: open}});
/** `quiet()`: nothing may come up now (a dialog, a hidden window, forms being filled); `claim(version)`: -> true the first time ever for a version (kept in the settings, so a restart does not say it again);
 * `toast(offer)`: shows it. -> {hold(offer), seen(), tell()}: what is held waits for a quiet moment; `seen`: the person opened the pop-up by themselves. */
export function createReadyNotice({quiet, claim, toast}) {
  let waiting = null, done = '';
  return {
    hold(offer) { waiting = offer && !offer.rollback && offer.version !== done ? offer : null; },   // going back to a stable version is the person's own ask
    seen() { if (waiting) { done = waiting.version; void claim(done); } waiting = null; },
    async tell() {
      const now = waiting;
      if (!now || quiet()) return;
      waiting = null; done = now.version;
      if (await claim(now.version)) toast(now);
    },
  };
}
