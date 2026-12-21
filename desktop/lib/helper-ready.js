// When the app may start its own work: Electron is ready AND Chromium's network helper has answered once. Everything that may block the main process at start waits for this first.
// Why (21 Dec 2026, coordinator 27, the owner's update to 0.9.77): the first start of a new version waits for macOS's Keychain question with the main process blocked. After about 15 s without a word from
// us the network helper gives up and exits, and a page loaded while Chromium starts another can be lost: an empty window with no error (6 of 44 starts blocked for 18 s; none of 20 with this contact first).
// Once it has answered, a long wait no longer ends it. Guards: test/unit/main/helper-ready.test.js (the order), integration/app/helper-ready.test.js (a real Electron, blocked past the limit).

const CAP_MS = 5000;   // a helper that never answers must not keep the app from opening; the start then goes on as it did before

/** -> a promise for the moment the app may start: whenReady, then one answer from the network helper (an empty host cache is cleared: nothing is fetched or looked up), at most `capMs`. */
export function helperReady({app, session, log = () => {}, capMs = CAP_MS, later = setTimeout, cancel = clearTimeout}) {
  return app.whenReady().then(async () => {
    let timer = null;
    const late = new Promise(resolve => { timer = later(() => resolve('no answer in time'), capMs); });
    const answered = Promise.resolve().then(() => session.defaultSession.clearHostResolverCache()).then(() => '', error => String(error?.message || error));
    const missed = await Promise.race([answered, late]);
    cancel(timer);
    if (missed) log(`the network helper did not answer before the start (${missed})`);
  });
}
