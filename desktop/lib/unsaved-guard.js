// Closing or reloading the main window while a page holds unsaved edits asks first (owner, 18 Oct 2026, UI redesign D2: "Warn before leaving Profile or
// closing the window with unsaved changes"): the page's save bar holds the unload (renderer/save-bar.js beforeunload), Electron then fires
// 'will-prevent-unload', and this asks Stay / Leave without saving. A hidden test window (e2e, screenshots) never waits on a dialog: it leaves.
// Guarded by test/unit/main/unsaved-guard.test.js.
import {t} from '../i18n/native.js';
export const UNSAVED_DIALOG = {type: 'question', defaultId: 0, cancelId: 0};

/**
 * contents: the window's webContents; window: the window; ask(options) → a promise of the pressed button's index (lib/own-popup-handlers.js).
 * Why (13 Dec 2026): our own pop-up answers later, and Electron wants the answer inside the event, so the page is held (Electron's default) while the person is asked, and "Leave without saving" asks for
 * the same leaving again: the quit, the close or the reload, let through this time.
 * app: a quit (⌘Q, an update's restart) that met the held unload was cancelled by it; after "Leave without saving" it goes on, or only the window
 * closed and the app stayed with none (seen 18 Oct 2026: a screenshot run never ended).
 */
export function guardUnsaved(contents, {ask, window = null, hidden = false, log = () => {}, app = null, later = setImmediate}) {
  let quitAsked = false, closing = false, asking = false, leaving = false;
  // A quit held by the quit check (lib/lifecycle.js, which listens first) has not happened: the person may take it back, so a "Leave without saving" given for it is over too.
  const asked = event => { quitAsked = !event?.defaultPrevented; if (!quitAsked) leaving = false; }, closes = () => { closing = true; };
  app?.on('before-quit', asked);
  window?.on('close', closes);   // Electron fires it before the page's beforeunload; a reload has none
  contents.once?.('destroyed', () => app?.removeListener('before-quit', asked));
  const again = () => { leaving = true; if (quitAsked) app.quit(); else if (closing) window.close(); else contents.reload(); };
  contents.on('did-finish-load', () => { leaving = false; });   // a reload let through: the next leaving is asked about again
  contents.on('will-prevent-unload', event => {
    if (hidden || leaving) {   // preventDefault here lets the unload go on
      event.preventDefault();
      if (hidden && quitAsked) later(() => app.quit());
      return;
    }
    if (asking) return;   // the pop-up is open already
    asking = true;
    Promise.resolve(ask({...UNSAVED_DIALOG, buttons: [t('native.unsavedStay'), t('native.unsavedLeave')],
      message: t('native.unsavedTitle'), detail: t('native.unsavedDetail')})).catch(() => 0).then(said => {
      asking = false;
      log('window', `unsaved changes on ${quitAsked ? 'quit' : 'close'}: ${said === 1 ? 'left' : 'stayed'}`);
      if (said === 1) later(again); else quitAsked = closing = false;   // Stay cancels the quit for good
    });
  });
}
