// The scheduled Gmail check (lib/background-handlers.js): it runs only while Gmail is connected, and says a lost connection once.
// Why (1 Jan 2027, seen in real use): with Gmail not connected the schedule still ran it and notified "Gmail check not checked" each time. The bar in the window stays.
// `mailSkippedAt` moves the next time on (lib/schedule.js nextMailAt) without touching lastMailAt, which says how far back the next real check reads.

/** -> the check's answer, or null when nothing ran. `connected()`: whether there is anything to read; `check()`: the check itself. */
export async function scheduledMail({storage, connected, check, now = Date.now}) {
  const had = storage.settings().mailWasConnected === true;
  if (connected()) {
    if (!had) storage.saveSettings({mailWasConnected: true});
    return check();
  }
  if (!had) { storage.saveSettings({mailSkippedAt: new Date(now()).toISOString()}); return null; }
  storage.saveSettings({mailWasConnected: false});
  return check();   // lost: this one run says so
}
