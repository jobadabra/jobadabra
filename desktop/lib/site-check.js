// Whether the site's own check is open on a held form, as its last report said (A166): the Send gate asks here, review.js answers. A module of its own so the two never import each other.
let read = () => false;

/** given: id -> boolean, from the module that holds the reports (review.js). */
export const readSiteCheck = given => { read = given; };
/** id: a session. -> true while its form's last report says the site's check is still open; false when no report is held. */
export const siteCheckOpen = id => read(id) === true;
