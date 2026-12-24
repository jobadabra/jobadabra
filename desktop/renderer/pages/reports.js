import {reportHeading} from '../final-pages-copy.js';
// Reports (owner's choice, 9 Oct 2026: one page, tabs Weekly · Insights · Funnel · Form fills · Searches): what Notion's 💡 Insights and 🎯 Pipeline
// pages showed, for every store. Weekly: a report in full (priorities, what worked, numbers, daily insights), ‹ › through the weeks.
// Insights: the history with its feedback (Useful / Not useful / Acting on it). Funnel: the Pipeline table and "Where to improve".
// Searches: every search run with the details it saved (pages/reports-searches.js, 25 Oct 2026). Run history: every run (pages/runs-tab.js, 4 Dec 2026). Form fills: lane F's view (pages/form-fills.js renderFormFills(container), mac-cd), mounted here. Data: IPC reportsInsights /
// insightFeedback (lib/reports-handlers.js) and Focus's funnel. Parts: .tabs, .data-table, the interview review's groups, .segmented.
// Pure parts: renderer/reports-view.js. Guards: test/unit/renderer/reports-view.test.js, test/unit/main/reports-handlers.test.js.
import {registerPart, visitPart} from './nav-history.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {plainError} from '../run-warnings.js';
import {el, pill} from '../components.js';
import {dayLabel, funnelRows, improveLines, insightItems, weeklyCardOf, weeklyReports} from '../reports-view.js';
import {weeklyCard} from './activity-cards.js';
import {$} from './core.js';
import {funnelCards} from './funnel-cards.js';
import {applyViewGate} from './notion-connect.js';
import {shared} from './shared.js';
import {kept, keptOne} from '../view-memory.js';

export const REPORT_TABS = [['weekly', t('pagesExtraLabels.weeklyReport'), 'weekly report search analysis priorities numbers week'],
  ['insights', t('pagesExtraLabels.insights'), 'insights history daily feedback useful'], ['funnel', t('pagesExtraLabels.funnel'), 'funnel pipeline conversion from previous where to improve'],
  ['fills', t('pagesExtraLabels.formFills'), 'form fills history runs fields timings extension'],
  ['searches', t('pagesFocusReports.searches'), 'searches find jobs runs details numbers employers boards how the search ran full report'],
  ['runs', t('pagesFocusReports.runHistory'), 'run history runs recent activity tasks log results queued failed schedule upcoming']];
const TABS = ['weekly', 'insights', 'funnel', 'fills', 'searches', 'runs'];
const state = {tab: keptOne('reports-tab', TABS) || 'weekly', insights: null, week: 0, error: '', openSearch: null};

function group(title, lines) {
  const box = el('div', 'iv-moments-group');
  if (title) box.append(el('h3', '', title));
  box.append(...lines.map(line => (line instanceof Node ? line : el('div', `iv-moment${line.quote ? ' muted' : ''}`, line.strong ? el('b', '', line.text) : (line.text ?? line.fold ?? String(line))))));
  return box;
}
const empty = text => [el('p', 'muted', text)];

function weeklyTab() {
  const weeks = weeklyReports(state.insights);
  if (!weeks.length) return empty(t('pagesReadyReports.noWeekly'));
  state.week = Math.min(state.week, weeks.length - 1);
  const week = weeks[state.week];
  const nav = el('div', 'inline');
  const older = Object.assign(el('button', 'secondary', t('pagesFocusReports.previousWeek')), {type: 'button', disabled: state.week >= weeks.length - 1});
  const newer = Object.assign(el('button', 'secondary', t('pagesFocusReports.nextWeek')), {type: 'button', disabled: state.week === 0});
  older.addEventListener('click', () => { state.week++; draw(); });
  newer.addEventListener('click', () => { state.week--; draw(); });
  nav.append(older, newer);
  const head = el('div', 'job-panel-head');
  head.append(el('p', 'muted small', [week.days || dayLabel(week.day), week.confidence && t('pagesShortReady.m296', {"confidence": week.confidence})].filter(Boolean).join(' · ')), nav);
  // The card Recent activity draws for this report, then the report's other sections in the same shape.
  const {weekly, extra} = weeklyCardOf(week);
  const card = weeklyCard(weekly, {dated: false});   // the line above already names the days
  card.classList.add('is-flat');   // inside #reports-body, already a card: no box in a box (as Form fills' cards)
  for (const part of extra) {
    const section = el('section', 'insight-section');
    section.append(el('h4', '', reportHeading(part.title)));
    const list = el('ul', 'insight-evidence');
    for (const line of part.lines) {
      const item = el('li', '', line.text);
      if (line.url) {
        const link = Object.assign(el('a', 'link', new URL(line.url).hostname + new URL(line.url).pathname), {href: line.url});
        link.addEventListener('click', event => { event.preventDefault(); window.pilot.openExternal(line.url); });
        item.append(line.text ? ' · ' : '', link);
      }
      list.append(item);
    }
    section.append(list);
    card.append(section);
  }
  return [head, card];
}

function feedbackChoice(item) {
  const box = el('div', 'segmented');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', t('pagesFocusReports.useful'));
  for (const value of ['Useful', 'Not useful', 'Acting on it']) {
    const button = Object.assign(el('button', item.feedback === value ? 'is-active' : '', t(({'Useful': 'pagesExtraLabels.useful', 'Not useful': 'pagesExtraLabels.notUseful', 'Acting on it': 'pagesExtraLabels.acting'})[value])), {type: 'button'});
    button.setAttribute('aria-pressed', String(item.feedback === value));
    button.addEventListener('click', async () => {
      const done = await window.pilot.insightFeedback(item.id, value).catch(error => ({ok: false, error: error.message}));
      if (!done.ok) { $('reports-state').textContent = plainError(t('pagesDynamicSessionReports.m324', {"value1": done.error || t('pagesAuditFirst.a67')})); return; }
      const row = state.insights.find(each => each.id === item.id);
      if (row) row.fields = {...row.fields, feedback: value};
      $('reports-state').textContent = t('pagesFocusReports.feedbackSaved');
      draw();
    });
    box.append(button);
  }
  return box;
}

function insightsTab() {
  const items = insightItems(state.insights);
  if (!items.length) return empty(t('pagesReadyReports.noInsights'));
  return items.map(item => {
    const box = el('section', 'card iv-moments-group reports-insight');   // one card per insight (#reports-body is then plain, see draw)
    const head = el('h3', '', item.title);
    head.prepend(pill(item.category || t('pagesActivity.insight'), item.category === 'Process' ? 'warn' : 'info'), ' ');
    box.append(el('p', 'muted small', [dayLabel(item.day), item.confidence && t('pagesShortReady.m297', {"confidence": item.confidence})].filter(Boolean).join(' · ')), head);
    // A process issue's own page (its action, "Supported hypothesis", the quotes); a daily insight's evidence and next step.
    if (item.groups.length) box.append(...item.groups.map(part => group(part.title, part.lines)));
    else box.append(...item.evidence.map(line => el('div', 'iv-moment', line)), ...(item.action ? [el('div', 'iv-moment', el('b', '', `👉 ${item.action}`))] : []));
    box.append(feedbackChoice(item));
    return box;
  });
}

async function funnelTab() {
  const read = await window.pilot.focus().catch(error => ({ok: false, error: error.message}));   // Focus's own read (shared with its page)
  const focus = read?.focus || {}, funnel = focus.funnel;
  if (!funnel?.steps?.length) return empty(read?.error ? t('pagesDynamicSessionReports.m325', {"plainError": plainError(read.error)}) : t('pagesReadyReports.noApplications'));
  const table = el('table', 'data-table');
  const head = el('tr');
  for (const name of [t('pagesFieldsStatus.step'), t('pagesExtraLabels.reached'), t('pagesExtraLabels.fromPrevious'), t('pagesExtraLabels.ofApplied'), t('pagesExtraLabels.stillOpen')]) head.append(el('th', '', name));
  table.append(head);
  for (const row of funnelRows(funnel)) {
    const line = el('tr');
    line.append(el('td', '', row.step), Object.assign(el('td', 'is-num', String(row.reached))), el('td', '', row.fromPrevious), el('td', '', row.ofApplied),
      Object.assign(el('td', 'is-num', String(row.open))));
    table.append(line);
  }
  const improve = improveLines(funnel);
  const steps = el('section', 'card');
  steps.append(table, el('p', 'muted small', t('pagesReadyReports.fromPrevious')));
  const better = el('section', 'card');
  if (improve.length) better.append(group(t('pagesExtraLabels.whereImprove'), improve.map(text => ({text}))));
  // The two funnels above the table (moved from Focus; owner, 8 Dec 2026); a step's click lists those opportunities in Jobs.
  const cards = funnelCards(funnel, (label, urls) => document.dispatchEvent(new CustomEvent('funnel-step-open', {detail: {label, urls}})));   // focus.js opens them in Jobs (no import: reports.js sits under nav and jobs)
  return [...cards, steps, ...(improve.length ? [better] : [])];
}

async function fillsTab(box) {
  // Lane F's view (mac-cd): it owns its list, detail and states. Until it lands, this tab says so.
  const view = await import('./form-fills.js').catch(() => null);
  if (!view?.renderFormFills) return empty(t('pagesReadyReports.pastFills'));
  view.renderFormFills(box);
  return null;
}

async function searchesTab(box) {
  const view = await import('./reports-searches.js');
  view.renderSearches(box, state.openSearch);
  state.openSearch = null;
}

async function draw() {
  kept('reports-tab', state.tab);
  document.querySelectorAll('[data-reports-tab]').forEach(tab => tab.classList.toggle('is-active', tab.dataset.reportsTab === state.tab));
  const box = $('reports-body');
  // Run history (owner, 4 Dec 2026): the run list and panel, moved here by pages/runs-tab.js; #reports-body waits hidden.
  box.hidden = state.tab === 'runs';
  document.dispatchEvent(new CustomEvent('reports-tab-shown', {detail: state.tab}));
  if (state.tab === 'runs') return;
  box.classList.toggle('is-plain', ['insights', 'funnel', 'searches'].includes(state.tab));   // their items are cards of their own: no box in a box
  if (state.tab === 'searches') { await searchesTab(box); return; }
  if (state.tab === 'fills') { const parts = await fillsTab(box); if (parts) box.replaceChildren(...parts); return; }
  if (state.tab === 'funnel') { box.replaceChildren(el('span', 'skeleton w-80'), el('span', 'skeleton w-60')); box.replaceChildren(...await funnelTab()); return; }
  if (state.error) { box.replaceChildren(...empty(t('pagesDynamicSessionReports.m326', {"plainError": plainError(state.error)}))); return; }
  if (!state.insights) { box.replaceChildren(el('span', 'skeleton w-80'), el('span', 'skeleton w-60'), el('span', 'skeleton w-40')); return; }
  box.replaceChildren(...(state.tab === 'insights' ? insightsTab() : weeklyTab()));
}

// Opens a tab (or the last one) and reads the insights again.
export async function loadReports(tab = state.tab) {
  shared.reportsTab = state.tab = tab;   // first: the gate follows the tab asked for (Run history passes it; ⌘K and Focus open Reports before they name the tab)
  if (applyViewGate('reports', {then: () => loadReports(tab)})) return;   // behind the Notion gate: nothing reads it (#410)
  state.error = '';
  $('reports-state').textContent = t('pagesCommon.refreshing');
  draw();
  const result = await window.pilot.reportsInsights().catch(error => ({ok: false, error: error.message}));
  state.insights = result.ok ? result.insights : state.insights;
  state.error = result.ok ? '' : result.error || t('pagesAuditFirst.a67');
  $('reports-state').textContent = result.ok ? t('pagesFocusReports.updatedNow') : '';
  if (!['fills', 'funnel', 'searches', 'runs'].includes(state.tab)) draw();
}

// Opens Reports on Searches with one run's full report (the "Full report →" link on a search's card and in Recent activity).
export function openSearchReport(runId) {
  state.openSearch = runId;
  return loadReports('searches');
}

// Opens Reports on Form fills with one fill's detail (What we learned's evidence chips, PR B2b).
export async function openFormFill(id) {
  (await import('./form-fills.js')).openFill(id);
  return loadReports('fills');
}

function pickReports(name) {
  shared.reportsTab = state.tab = name;
  if (applyViewGate('reports', {then: () => loadReports(name)})) return;
  draw();
}

export function init() {
  document.addEventListener('reports-pick-tab', event => { shared.reportsTab = state.tab = event.detail; });   // Run history's ways in (pages/runs-tab.js showRunsTab), before Reports opens
  // A tab picked: from Run history (open without Notion) to a gated tab, the gate comes back, and the tab opens once Notion is connected.
  document.querySelectorAll('[data-reports-tab]').forEach(tab => tab.addEventListener('click', () => {
    visitPart('reports', tab.dataset.reportsTab, state.tab);
    pickReports(tab.dataset.reportsTab);
  }));
  // Back to a tab, or to one fill ("fills/<id>").
  registerPart('reports', part => {
    const [name, id] = part.split('/');
    if (name === 'fills') void import('./form-fills.js').then(view => view.showFill(id || null));
    if (name !== state.tab) pickReports(name);
  });
}
