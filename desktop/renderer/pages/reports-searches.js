// Reports → Searches (mounted by pages/reports.js: renderSearches(container)): every search run with the details it saved (lib/searches-handlers.js).
// A row of totals, then a card per run (icon tile, name, result pill, where and how long, jobs added); a card opens its full report in place:
// the main figures as summary tiles, then widget cards: the steps as bars sized by time, jobs from postings down to your list, employers, job boards,
// AI, problems, scoring and the technical log (folded). Built from page-parts summaryTiles, components (tile, pill, chip, numberStrip, liveDot) and the
// insight card; only the layout of the report's card grid and its bars is new (reports-searches.css). Logic: renderer/searches-view.js.
// Guarded by test/unit/renderer/searches-view.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {plainError} from '../run-warnings.js';
import {pairRows} from '../card-grid.js';
import {chip, el, liveDot, numberStrip, pill, tile} from '../components.js';
import {summaryTiles} from '../page-parts.js';
import {byStore, storeName} from '../store-words.js';
import {broughtFew} from '../report-places.js';
import {runWhen} from './core.js';
import {reportSearch, warmStrategy} from './report.js';
import {listLine, listRow, metaOf, report} from '../searches-view.js';

const state = {runs: null, open: null, full: null};
let host = null;
const label = text => (text === 'OK' ? t('pagesCommon.done') : text);
const kicker = (category, title, tone) => { const head = el('div', 'rs-card-head'); head.append(el('span', 'insight-category', category), ...(tone ? [pill(title, tone, {dot: true})] : [el('h3', 'rs-card-title', title)])); return head; };
// A status chip is a pill in its tone (the chip component colours only 'bad'); a plain value stays a chip.
const badge = item => (item.tone ? pill(item.detail ? `${item.label} · ${item.detail}` : item.label, item.tone, {dot: true}) : chip(item.label, {detail: item.detail || ''}));

function widget(card) {
  const box = el('section', `card rs-card rs-${card.kind}${card.wide ? ' is-wide' : ''}`);   // a wide card takes its own row (components.css .card-grid)
  box.dataset.card = card.id;
  if (card.kind === 'fold') {
    const fold = el('details', 'rs-fold'), summary = el('summary', '');
    summary.append(el('b', '', card.title), el('span', 'muted small', t('pagesShortReady.m289', {"length": card.lines.length, count: card.lines.length})));
    const list = el('ul', 'insight-evidence');
    list.append(...card.lines.map(text => el('li', card.mono ? 'mono' : '', text)));
    fold.append(summary, list);
    box.append(fold);
    return box;
  }
  box.append(kicker(card.category, card.title, card.kind === 'list' ? card.tone : ''));
  if (card.kind === 'steps') {
    const rows = el('div', 'rs-steps');
    for (const step of card.steps) {
      const row = el('div', 'rs-step'), bar = el('span', 'bar'), fill = el('span', '');
      fill.style.width = `${step.share}%`;
      bar.append(fill);
      row.append(liveDot('done'), el('b', '', step.label), el('span', 'muted small', t('pagesShortReady.m290', {"at": step.at})), bar, el('span', 'rs-took', step.took));
      rows.append(row);
    }
    box.append(rows);
  }
  if (card.kind === 'funnel') {
    const rows = el('div', 'rs-bars');
    for (const bar of card.bars) {
      const row = el('div', `rs-bar-row tone-${bar.tone}`), track = el('span', 'bar'), fill = el('span', '');
      fill.style.width = `${bar.share}%`;
      track.append(fill);
      row.append(el('span', 'rs-bar-label', bar.label), track, el('b', 'rs-bar-value', bar.value));
      rows.append(row);
    }
    box.append(rows);
  }
  if (card.kind === 'boards' && card.rows.length) {
    const rows = el('div', 'rs-board-rows');
    for (const row of card.rows) {
      const line = el('div', 'rs-board');
      line.append(tile('globe', 'info'), el('b', '', row.name), chip(t('pagesShortReady.m292', {"jobs": row.jobs})), chip(t('pagesShortReady.m293', {"relevant": row.relevant}), {tone: row.relevant === '0' ? '' : 'good'}));
      rows.append(line);
    }
    box.append(rows);
  }
  if (card.cells?.length) box.append(numberStrip(card.cells));
  if (card.chips?.length) { const chips = el('div', 'rs-values'); chips.append(...card.chips.map(badge)); box.append(chips); }
  if (card.kind === 'list' && card.lines.length) { const list = el('ul', 'insight-evidence'); list.append(...card.lines.map(text => el('li', '', text))); box.append(list); }
  return box;
}

function listView() {
  const box = el('div', 'rs-list');
  const rows = state.runs.map(listRow);
  box.append(el('p', 'muted small', listLine(rows)));
  if (!rows.length) {
    const empty = el('section', 'card');
    empty.append(el('p', 'empty', t('pagesReadyReports.noSearches')));
    box.append(empty);
    return box;
  }
  const added = state.runs.reduce((sum, run) => sum + (Number(run.stats?.new_jobs) || 0), 0);
  const employers = state.runs.reduce((sum, run) => sum + (Number(run.details?.employers?.employers_checked) || 0), 0);
  const problems = state.runs.filter(run => run.details?.problems?.length || run.status === 'Failed' || run.status === 'Warnings').length;
  box.append(summaryTiles([{icon: 'search', tone: 'signal', label: t('pagesFocusReports.searches'), value: String(rows.length)}, {icon: 'plus', tone: 'good', label: t('pagesFocusReports.jobsAdded'), value: String(added)},
    {icon: 'building', tone: 'violet', label: t('pagesJobs.employersChecked'), value: String(employers)}, {icon: problems ? 'alert' : 'check-circle', tone: problems ? 'warn' : 'good', label: t('pagesFocusReports.withProblems'), value: String(problems)}]));
  const items = el('div', 'rs-runs');
  for (const run of rows) {
    const card = el('section', `card rs-run is-${run.tone}`), words = el('div', 'rs-run-words'), head = el('div', 'rs-run-head');
    head.append(el('b', '', run.name), pill(label(run.outcome), run.tone, {dot: true}));
    words.append(head, el('span', 'muted small', `${runWhen(run.at)} · ${metaOf(run)}`));
    const open = Object.assign(el('button', 'secondary', t('pagesFocusReports.fullReport')), {type: 'button', title: t('pagesFocusReports.openReport')});
    const number = el('div', 'rs-run-number'); number.append(el('b', '', run.added === null ? '–' : String(run.added)), el('span', 'muted small', t('pagesProfile.added')));
    card.append(tile(run.outcome === 'Failed' ? 'alert' : 'search', run.tone === 'neutral' ? 'neutral' : run.tone), words, number, open);
    card.dataset.id = run.id;
    card.addEventListener('click', () => openRun(run.id));
    items.append(card);
  }
  box.append(items);
  return box;
}

// Report this search from its full report: any search of the list, so "few" and the attempt id (only the newest one's) are told by its place in the list.
function reportShown(row, view) {
  const at = state.runs.findIndex(run => run.id === row.id), earlier = state.runs.slice(at).map(run => { const one = listRow(run); return {ok: one.outcome !== 'Failed', new: one.added}; });
  return reportSearch({pageId: row.id, startedAt: view.at, new: view.added ?? undefined, problem: view.outcome === 'Failed' ? view.outcome : '', log: String(row.log || '').split('\n').filter(Boolean)},
    {failed: view.outcome === 'Failed', few: broughtFew(earlier)});   // no attempt id: the history also holds searches run elsewhere (cloud), which this app's id is not
}

function detailView(row) {
  const view = listRow(row), {tiles, cards} = report(row), box = el('div', 'rs-detail');
  box.dataset.id = row.id;
  const back = Object.assign(el('button', 'link', t('pagesFocusReports.allSearches')), {type: 'button'});
  back.addEventListener('click', () => { state.open = state.full = null; draw(); });
  const head = el('section', 'card rs-head'), words = el('div', 'rs-run-words'), title = el('div', 'rs-run-head');
  title.append(el('h3', 'insight-title', view.name), pill(label(view.outcome), view.tone, {dot: true}));
  words.append(el('span', 'insight-category', runWhen(view.at)), title, el('span', 'muted small', metaOf(view)));
  void warmStrategy();
  const report_ = Object.assign(el('button', 'secondary', t('pagesReport.searchTitle')), {type: 'button'});
  report_.addEventListener('click', () => reportShown(row, view));
  head.append(tile(view.outcome === 'Failed' ? 'alert' : 'search', view.tone === 'neutral' ? 'neutral' : view.tone), words, report_);
  const backLine = el('div', ''); backLine.append(back);
  box.append(backLine, head);
  if (tiles.length) box.append(summaryTiles(tiles));
  const grid = el('div', 'card-grid rs-grid');
  grid.append(...cards.map(widget));
  pairRows(grid);   // an odd card out takes its row: no half row left empty
  box.append(grid);
  return box;
}

function draw() {
  if (!host) return;
  if (!state.runs) { host.replaceChildren(el('p', 'muted', t('pagesDynamicSessionReports.m322', {"storeName": storeName()}))); return; }
  const row = state.open && (state.full || state.runs.find(run => run.id === state.open));
  host.replaceChildren(row ? detailView(row) : listView());
}

async function openRun(id) {
  state.open = id;
  state.full = null;
  draw();
  const answer = await window.pilot.reportsSearch(id).catch(() => null);
  if (state.open === id && answer?.run) { state.full = answer.run; draw(); }
}

// Opens the list, or one run's report (the "Full report →" link on a search's card, pages/reports.js openSearchReport).
export async function renderSearches(container, openId = null) {
  host = container;
  if (openId) state.open = openId;
  draw();
  const answer = await window.pilot.reportsSearches().catch(error => ({error: error.message}));
  if (host !== container) return;
  if (answer?.error) {
    const retry = Object.assign(el('button', 'link', t('pagesCommon.retry')), {type: 'button'});
    retry.addEventListener('click', () => renderSearches(container));
    host.replaceChildren(el('p', 'message error', t('pagesDynamicSessionReports.m323', {"storeName": storeName(), "plainError": plainError(answer.error)})),
      el('p', 'muted small', byStore(t('pagesReadyReports.searchesNotion'), t('pagesReadyReports.searchesLocal'))), retry);
    return;
  }
  state.runs = answer?.runs || [];
  if (state.open && !state.runs.some(run => run.id === state.open)) state.open = null;
  else if (state.open) { openRun(state.open); return; }
  draw();
}
