// "New in this version": one card on Focus after an update, when the release lists something (renderer/whats-new-list.js): at most three lines, each with "Show me", which only opens the place.
// Why (owner, 13 Dec 2026, the feature discovery plan): whether and which is lib/feature-hints.js news(); a fresh install sees none; it goes with the day, with Close or with Show me. At its bottom, the link to the version's page on the website; an update without a card says it in a toast (renderer/updated-toast.js).
// Guard: test/unit/renderer/whats-new.test.js, integration/app/screen-feature-hints.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {NEWS} from '../whats-new-list.js';
import {openPage} from '../updated-toast.js';

const LIT_MS = 4000;   // Why (13 Dec 2026): long enough to find the lit control after the page moved
const words = (id, part) => t(`pagesDiscoveryTours.news${id[0].toUpperCase()}${id.slice(1)}${part}`);

/** Opens a feature's place and lights it for a moment. `open`: {view(name, options), applying(tab)}. */
export function showMe(item, open) {
  open.view(item.view, {section: item.section || ''});
  if (item.applying) open.applying(item.applying);
  setTimeout(() => {   // the page draws first
    const target = document.querySelector(item.target);
    if (!target) return;
    target.scrollIntoView({block: 'center'});
    target.classList.add('menu-tour-lit');
    setTimeout(() => target.classList.remove('menu-tour-lit'), LIT_MS);
  }, 150);
}

/** The card for these ids, or null when none is known. `done()` after any button. `page`: {version, url} of the running version, for the link at its bottom (a source run has none). */
export function newsCard(ids, open, done = () => {}, page = null) {
  const items = NEWS.filter(item => ids.includes(item.id));
  if (!items.length) return null;
  const card = el('section', 'card news-card'), head = el('div', 'focus-card-head'), title = el('h2', 'with-glyph'), list = el('ul', 'news-list');
  const press = (node, run) => { node.type = 'button'; node.addEventListener('click', () => { card.remove(); done(); run?.(); }); return node; };
  title.append(icon('sparkle'), el('span', '', t('pagesDiscoveryTours.newsTitle')));
  const close = press(el('button', 'secondary icon-btn'));
  close.append(icon('close'));
  close.title = t('pagesCommon.close');
  close.setAttribute('aria-label', t('pagesCommon.close'));
  head.append(title, close);
  for (const item of items) {
    const row = el('li', 'news-row'), text = el('div', 'feature-hint-words');
    text.append(el('b', '', words(item.id, 'Title')), el('p', 'muted', words(item.id, 'Text')));
    row.append(icon(item.icon), text, press(el('button', 'secondary', t('pagesDiscoveryTours.showMe')), () => showMe(item, open)));
    list.append(row);
  }
  card.append(head, list);
  if (page?.url) {
    const more = Object.assign(el('a', 'link news-more', `${t('pagesDiscoveryTours.seeNewIn', {version: page.version})} →`), {href: page.url});
    more.addEventListener('click', event => { event.preventDefault(); openPage(page.url); });   // the card stays: "Show me" is still there when they come back
    card.append(more);
  }
  return card;
}
