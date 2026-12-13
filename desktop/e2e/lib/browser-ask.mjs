/* global localStorage */
// The pop-up "Ready to send needs Jobadabra's browser" (renderer/pages/schedule-needs-browser.js) counts as shown already, like the Ready to send notice (readyToldAt) beside it.
// Why (13 Dec 2026, PR 4692's red "every Settings section renders"): a seeded app is set up and has no such browser, so the pop-up opened over the page a step pressed on.
// Job: run the backbone

/** Marks the pop-up as shown for every day of the run. Takes the app's page; call it before the reload that follows the seed. */
export const browserAskSeen = page => page.evaluate(() => localStorage.setItem('jp.browser.asked', '9999-12-31'));
