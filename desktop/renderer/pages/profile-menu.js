// The Profile page's ⋯ menu (owner, 18 Oct 2026, UI redesign fix 10): the quiet home of "Fill empty details from my CV", instead of
// orange links on the Contact card. It held "View source in Notion" until 3 Dec 2026 (owner: "Remove all link to Notion"). Also in ⌘K
// (pages/nav.js). Guarded by test/unit/renderer/profile-page.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {moreButton} from '../components.js';
import {loadProposals} from './contact-proposals.js';

// The Fill result is said in the Contact card's own line; the values are drafts on the page bar, marked "From your CV", never saved by themselves.
export function fillFromCv(openTab) { openTab('details'); return loadProposals({again: true}); }
export function profileMenuItems(openTab) {
  const items = [{label: t('pagesDetails.fillFromCv'), run: () => fillFromCv(openTab)}];
  return items;
}
/** Mount the Profile menu in an optional slot; actions use the supplied tab opener. */
export function mountProfileMenu(slot, openTab) { slot?.replaceChildren(moreButton(() => profileMenuItems(openTab), t('pagesDetails.profileMore'))); }
