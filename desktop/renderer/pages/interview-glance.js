// Interviews → Overview's "Next up" strip (owner, 3 Dec 2026): the meetings coming up, the recordings not saved yet and the steps left to
// practise, one row each; a row opens its tab. Each part reports here once it has drawn (calendar.js, interviews.js): the strip reads nothing itself.
import {$} from './core.js';
import {t} from '../../i18n/index.js';
import '../../i18n/screens-pages.js';
import {countUnsaved, showIvTab} from './interview-tabs.js';

const set = (id, text) => { const node = $(id); if (node) node.textContent = text; };

// next: up to three "Company, day" labels (the line shows the soonest; the others are its tooltip), soonest first; count: every meeting coming up; loading: nothing read yet.
export function glanceMeetings(next, count, loading) {
  set('iv-glance-meetings', loading ? '–' : String(count));
  set('iv-glance-next', next.length ? `· ${next[0]}` : '');
  const row = $('iv-glance-next')?.closest('button');
  if (row) row.title = next.join('\n');
}
// item: the soonest interview's prep (pages/prep.js viewPrep's item: page_id, company, job, url, notion_url), or null to hide the button.
export function glancePrep(item) {
  const button = $('iv-glance-prep');
  if (!button) return;
  button.hidden = !item;
  if (!item) return;
  set('iv-glance-prep-label', t('pagesCommon.prepShort'));
  button.title = `${t('pagesCommon.prepOpenTitle')} (${item.company || item.job})`;
  button.onclick = () => import('./prep.js').then(({viewPrep}) => viewPrep(item));   // loaded when asked: prep.js imports the job drawer
}
// count: the recordings on this Mac not saved yet (interviews.js renderDrafts); sets the strip's number and the Recordings tab's pill.
export function glanceDrafts(count) {
  set('iv-glance-drafts', String(count));
  countUnsaved(count);   // and the Recordings tab's pill
}
// view: the Insights card's view (interview-insight.js insightView), or null before any insight.
export function glanceInsight(view) {
  set('iv-glance-steps', String(view?.practice?.pending || 0));
  const row = $('iv-glance-steps')?.closest('button');   // the primary signal: the row's tooltip, so the line stays short
  if (row) row.title = view && !view.empty && view.primary?.headline ? view.primary.headline : '';
}
// Wires each Next up row to open its tab (data-iv-go in index.html). Called once by interviews.js init.
export function initGlance() {
  for (const row of document.querySelectorAll('[data-iv-go]')) row.addEventListener('click', () => showIvTab(row.dataset.ivGo));
}
