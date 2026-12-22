// Whether a notice is about the application already open in the drawer: the person sees it there, so no toast (owner, 0.9.93).

/**
 * @param {{view?: string, session?: string}|null} place the notice's cleaned target (renderer/targets.js)
 * @param {{open: string|null, shown: boolean}} drawer the session the drawer is on, and whether it is open in front
 * @returns {boolean} true: the drawer already shows it (the bell still keeps the notice)
 */
export const seenInDrawer = (place, {open, shown}) => !!shown && place?.view === 'sessions' && !!place.session && place.session === open;
