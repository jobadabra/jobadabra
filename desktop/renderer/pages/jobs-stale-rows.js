// Redraws the Jobs rows when Jobs opens after a session changed behind it (renderer/jobs-stale.js holds the rule; this file wires it to the window's events).
// Why (17 Dec 2026, coordinator 27's run: a session cancelled from the Applying drawer still showed "View session" on Jobs, with no apply modes, until Focus and back): a session
// change redraws Jobs only while Jobs is the page shown, and opening Jobs shows its last rows. pages/jobs.js hands in renderJobs (no import of jobs-render.js: it would close a cycle).
// Guard: test/unit/renderer/jobs-stale-rows.test.js.
import {createStaleRows} from '../jobs-stale.js';

/** Wires the redraw once; `renderJobs` draws the rows. */
export function watchStaleRows(renderJobs) {
  const staleRows = createStaleRows({shown: () => !document.querySelector('.view[data-view="jobs"]')?.hidden, render: () => renderJobs()});
  document.addEventListener('sessions-loaded', () => staleRows.sessionsChanged());
  document.addEventListener('page-opened', event => staleRows.pageOpened(event.detail));
}
