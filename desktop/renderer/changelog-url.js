// The address of a version's changelog page on the website, for the window and the app (lib/build-handlers.js, lib/just-updated.js, pages/update-dialog.js).
const CHANGELOG = 'https://www.jobadabra.top/changelog';
/** The list of versions, which always exists. */
export const changelogList = CHANGELOG;
/** A version's own page on the website, with everything new in it (jobadabra-web admin/changelog-page.js). A version the site does not know gets its 404 page, which leads to the list. */
export const changelogOf = version => `${CHANGELOG}/${encodeURIComponent(version)}`;
