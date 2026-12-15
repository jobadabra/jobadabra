// The first-launch tour's sample job, as a row with its menu open and as the drawer. The drawer: the real drawer's own parts (header, tab strip, Documents tab) drawn once into the drawer's place for the "Open a job" stop, then taken away.
// Why (owner, 12 Dec 2026: "there should be no job... we can add a sample/demo/empty/blank job just to demonstrate"): it is a drawing, never a job. It is not in shared.allJobs,
// no store or engine is asked, and `inert` keeps every button in it (Tailor CV too) from being pressed, so nothing can save, count, score or send it. Guard: test/unit/renderer/tour-sample.test.js.
import '../../i18n/screens-helpers.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {rowApply} from '../apply-settings-model.js';
import {el, menuPicture, moreButton, pill} from '../components.js';
import {fitRing} from '../fit-ring.js';
import {rowModel} from '../job-row-model.js';
import {TABS} from '../job-page-view.js';
import {documentsTab} from '../job-drawer/tab-documents.js';
import {drawerHeader} from '../job-drawer/header.js';
import {tabStrip} from '../job-drawer/tabs.js';
import {band, statusPill} from '../jobs-view.js';
import {icon} from '../icons.js';
import {companyCell, placeCell} from './jobs-row-cells.js';

const none = () => {};
const sampleJob = () => Object.freeze({title: t('helperGuide.sampleJob'), company: t('helperGuide.sampleCompany'), fit: 82, code: 'sample'});

// The lines of a job's ⋯ menu the tour names, in the order pages/jobs-render.js lists them.
const menuLines = () => [
  {icon: 'file', label: t('pagesJobs.openJobPage')}, {icon: 'send', label: `${t('pagesJobs.applyThisJobWith')}…`},
  {icon: 'scissors', label: t('pagesActivity.tailor')}, {icon: 'scale', label: t('pagesJobs.checkCv')}, {icon: 'refresh', label: t('pagesJobsHelp.oneLabel')},
  '-', {icon: 'bookmark', label: t('pagesCommon.save')}, {icon: 'tick', label: t('pagesJobs.markApplied')}, {icon: 'close', label: t('pagesCommon.dismiss'), danger: true},
];

/** Draws the sample job's row, its ⋯ menu open under it, above the jobs list `list`. -> the function that takes it away again (safe to call twice). */
export function showSampleRow(list) {
  const job = {...sampleJob(), status: 'unreviewed', work_mode: 'remote'}, status = statusPill(job);
  const row = el('article', 'job-row'), fit = el('div', `fit-cell ${band(job.fit)}`), role = el('div', 'role'), state = el('div', 'status-cell'), actions = el('div', 'row-actions');
  const ring = el('div', 'fit-ring-row');
  ring.append(fitRing(job.fit), icon('chevron', 'icon fit-caret is-hidden'));   // the caret's place, so the rings line up
  fit.append(ring);
  role.append(el('div', 'title-line', el('b', '', job.title)), pill(t('helperGuide.sampleTag'), 'info'));
  state.append(pill(status.label, status.tone));
  actions.append(el('button', 'row-main state-apply', rowApply().label), moreButton([]));
  row.append(fit, role, companyCell(rowModel(job)), placeCell(job), state, actions);
  const holder = Object.assign(el('div', 'tour-job-row'), {id: 'tour-job-row', inert: true});
  holder.append(row, menuPicture(menuLines()));
  list.before(holder);
  return () => holder.remove();
}

// The lines of the ⋯ beside Find jobs, in the order pages/actions.js lists them (owner, 15 Dec 2026: a stop that shows them); the last two take the words of
// their hidden buttons, as that menu does.
const named = id => document.getElementById(id)?.querySelector('[data-i18n]')?.textContent.trim() || '';
const findLines = () => [
  {icon: 'search', label: t('pagesActivity.browserFind')}, {icon: 'file-text', label: t('pagesActivity.readBoard')}, {icon: 'globe', label: t('pagesActivity.addBoard')},
  '-', {icon: 'plus', label: t('pagesActivity.addJob')}, {icon: 'zap', label: named('triage-open')}, {icon: 'external', label: named('jobs-export')},
];

/** Draws the Find jobs ⋯ menu open under its `button`, as a picture: nothing in it can be pressed. -> the function that takes it away again (safe to call twice). */
export function showFindMenu(button) {
  const rect = button.getBoundingClientRect(), picture = menuPicture(findLines());
  picture.id = 'tour-find-menu';
  picture.classList.add('is-floating');
  Object.assign(picture.style, {top: `${Math.round(rect.bottom + 6 + window.scrollY)}px`, right: `${Math.round(document.documentElement.clientWidth - rect.right)}px`});
  document.body.append(picture);
  return () => picture.remove();
}

/** Draws the sample into the drawer `layer` and `panel` and shows it. -> the function that takes it away again (safe to call twice). */
export function showSample(layer, panel) {
  const job = sampleJob();
  const head = drawerHeader(job, null, {at: null, back: null, expanded: false, on: {prev: none, next: none, interviews: none, prepare: none, expand: none, close: none}});
  head.querySelector('h2').append(' ', pill(t('helperGuide.sampleTag'), 'info'));
  const body = el('div', 'jd-body');
  body.append(...documentsTab({job, parts: {kit: {letter: t('helperGuide.sampleLetter')}}}, none));
  panel.replaceChildren(head, tabStrip(TABS, 'documents', none), body);
  panel.inert = true;
  layer.hidden = false;
  return () => {
    if (!panel.inert) return;
    panel.inert = false;
    panel.replaceChildren();
    layer.hidden = true;
  };
}
