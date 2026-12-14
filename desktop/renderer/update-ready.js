// When the pop-up about a newer version (pages/update-dialog.js) opens by itself: once per version, in a quiet moment.
// Why (owner, 15 Dec 2026: "the update popup I'd like to be a popup, not a toast notification"): a background check only lit the Update button in the menu foot, and nobody noticed.
// Guard: test/unit/renderer/update-ready.test.js.

/** `quiet()`: nothing may come up now (a dialog, a hidden window, applications running, the person typing); `claim(version)`: -> true the first time ever for a version (kept in the settings, so a restart does not
 * open it again); `open(offer)`: opens the pop-up. -> {hold(offer), seen(), tell()}: what is held waits for a quiet moment; `seen`: the person opened the pop-up by themselves. */
export function createReadyNotice({quiet, claim, open}) {
  let waiting = null, done = '';
  return {
    hold(offer) { waiting = offer && !offer.rollback && offer.version !== done ? offer : null; },   // going back to a stable version is the person's own ask
    seen() { if (waiting) { done = waiting.version; void claim(done); } waiting = null; },
    async tell() {
      const now = waiting;
      if (!now || quiet()) return;
      waiting = null; done = now.version;
      if (await claim(now.version)) open(now);
    },
  };
}
