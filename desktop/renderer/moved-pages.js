// Pages that moved: the old view name opens its new place, so a run card, ⌘K, a notification, a reload or back still lands there.
// Employers (owner, 4 Dec 2026): "Employers & job boards" after Automation; Automation sets when the search runs, Employers where it looks.
const MOVED_TO_SETTINGS = {employers: 'employers'};
// Actions (owner, 4 Dec 2026: "hide/remove the Actions menu item and screen", "The Actions -> Runs tab or Recent Runs will go to Reports, on a separate tab"):
// the page is kept in the code but retired (data-retired in index.html); its old name opens Reports → Run history.
const MOVED_TO_REPORTS = {actions: 'runs'};
// Where each Actions task lives now (plan docs/superpowers/plans/2026-12-04-hide-actions.md): its ⌘K entry brings you to this button (pages/nav.js).
export const TASK_HOMES = {
  run: {view: 'jobs', id: 'refresh'},             // Find jobs: the Jobs page's own button
  tailor: {view: 'jobs', id: 'jobs-select'},      // Tailor: Select jobs on the list, then Tailor CV + cover letter
  mail: {view: 'focus', id: 'focus-mail-check'},  // Check Gmail & Calendar: "Check now" by Up next
  visits: {view: 'jobs', id: 'find-more'},        // Find jobs using your browser: the ⋯ beside Find jobs
};

/** The Settings section an old page name now opens, or '' for a page that is still its own. */
export const settingsSectionOf = name => MOVED_TO_SETTINGS[name] || '';
/** The Reports tab an old page name now opens, or ''. */
export const reportsTabOf = name => MOVED_TO_REPORTS[name] || '';
/** The old page name a Settings section stands for, or '' (back/forward keeps that name, so replaying it opens the section again). */
export const movedPageOf = section => Object.keys(MOVED_TO_SETTINGS).find(name => MOVED_TO_SETTINGS[name] === section) || '';
