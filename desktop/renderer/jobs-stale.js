// Whether the Jobs rows went out of date while Jobs was hidden, so opening Jobs redraws them once (renderer/pages/jobs-render.js). Pure: `shown` and `render` are passed in.
// Why (17 Dec 2026, coordinator 27's run: a session cancelled from the Applying drawer still showed "View session" on Jobs, with no apply modes, until Focus and back): a session
// change redraws Jobs only while Jobs is the page shown, and opening Jobs shows its last rows. Guard: test/unit/renderer/jobs-stale-rows.test.js.

/** deps: {shown(): Jobs is the page shown, render(): redraws the rows}. -> {sessionsChanged(): the session list changed, pageOpened(name): a page was opened}. */
export function createStaleRows({shown, render}) {
  let stale = false;
  return {
    sessionsChanged() { if (!shown()) stale = true; },
    pageOpened(name) { if (name !== 'jobs' || !stale) return; stale = false; render(); },
  };
}
