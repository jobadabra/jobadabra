// Pages that moved into Settings: the old view name opens its Settings section, so a run card, ⌘K, a reload or back still lands there.
// Employers (owner, 4 Dec 2026): "Employers & job boards" after Automation; Automation sets when the search runs, Employers where it looks.
const MOVED_TO_SETTINGS = {employers: 'employers'};

/** The Settings section an old page name now opens, or '' for a page that is still its own. */
export const settingsSectionOf = name => MOVED_TO_SETTINGS[name] || '';
/** The old page name a Settings section stands for, or '' (back/forward keeps that name, so replaying it opens the section again). */
export const movedPageOf = section => Object.keys(MOVED_TO_SETTINGS).find(name => MOVED_TO_SETTINGS[name] === section) || '';
