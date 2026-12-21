// The title of a run that ended before it filled anything, by its ending (item.stuck): the drawer's title and the row's line are this one text, so they cannot disagree. Pure: no window, no I/O.
// Guard: test/unit/renderer/ending-row-drawer.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';

const TITLES = {incomplete: 'nothingFilled', email: 'sendByEmail', told: 'pageInstructions', other: 'cannotTell', site_broken: 'siteNoAnswer'};
/** The title of an ending (application-journey.js STUCK, all but the account's own); one with no words of its own, 'no-form' too, could not be reached. */
export const endingTitle = stuck => t(`pagesSession.${Object.hasOwn(TITLES, stuck) ? TITLES[stuck] : 'cannotReach'}`);
