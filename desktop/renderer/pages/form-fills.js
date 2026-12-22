// Reports → Form fills (mounted by pages/reports.js: renderFormFills(container), called each time the tab opens): past extension fills
// and Claude sessions from the active store (lib/form-fills-handlers.js). A list of jobs (search, outcome filter); a row opens its
// detail in place: the job's tries, the chosen try's field table (result, value, source, what changed), Left for you, learnings, step timings or the
// session's timeline and numbers. Drawn inside the Reports card, so tables are .data-table (no box in a box); shared components only.
// Logic without a window: renderer/form-fills-view.js. Guarded by test/unit/renderer/form-fills-view.test.js, test/unit/main/form-fills-handlers.test.js.
import {go, previousIs, visitPart} from './nav-history.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {plainError} from '../run-warnings.js';
import {cardHead, el, numberStrip, pill} from '../components.js';
import {columnOf, stageText} from '../jobs-board-rules.js';

import {changedFields, countsOf, durationOf, fieldsOf, filterJobs, jobsOfRuns, reopened} from '../form-fills-jobs.js';
import {icon} from '../icons.js';
import {byStore, storeName} from '../store-words.js';
import {runWhen} from './core.js';
import {shared} from './shared.js';
import {attachments, hostOf, isSession, learnings, leftForYou, listLine, sessionNumbers, steps, summary, timeline, withTimeout} from '../form-fills-view.js';

// `full`: the runs read whole (their field table), by id; null = that read failed. `reading`: ids and the list read now in flight.
const state = {runs: null, open: null, text: '', outcome: '', full: new Map(), reading: new Set(), list: null};
const READ_TIMEOUT_MS = 20000, LIMIT = 200;   // the read's own limit (lib/form-fills-handlers.js)
let host = null;

const table = (heads, rows) => {
  const t = el('table', 'data-table');
  const head = el('tr', '');
  head.append(...heads.map(text => el('th', '', text)));
  const thead = el('thead', ''); thead.append(head);
  const tbody = el('tbody', '');
  tbody.append(...rows);
  t.append(thead, tbody);
  return t;
};
const tr = (...cells) => { const row = el('tr', ''); row.append(...cells.map(c => { const td = el('td', ''); td.append(c); return td; })); return row; };
// A section of the detail: the insight card's (heading over a bullet list or a table), so it reads like the other result cards.
const section = (title, ...children) => { const box = el('section', 'insight-section'); box.append(el('h4', '', title), ...children); return box; };
const list = items => { const ul = el('ul', 'insight-evidence'); ul.append(...items.map(text => el('li', '', text))); return ul; };
const numbers = pairs => numberStrip(pairs.map(([label, value]) => ({label, value})));

// Where the job is now, apart from what the last fill said: the person's own stage, else "Applied" where that fill saw the form sent.
const jobStage = group => {
  if (columnOf(group.job)) return pill(stageText(columnOf(group.job)), group.job.status === 'applied' && group.job.stage !== 'Applying' ? 'good' : 'neutral');
  return summary(group.last).outcome === 'Submitted' ? pill(stageText('Applied'), 'good') : el('span', 'muted', '–');
};
const filledWords = run => {
  const counts = countsOf(run), s = summary(run);
  if (counts) return [t('pagesFormFills.filledOf', counts), counts.optionalLeft && t('pagesFormFills.optionalLeft', {count: counts.optionalLeft})].filter(Boolean).join(' · ');
  if (s.fields === null) return '–';
  return s.fields === 0 ? t('pagesFormFills.nothingNew') : [String(s.fields), s.left && t('pagesShortJobs.m143', {left: s.left}).replace(/^\s*·\s*/, '')].filter(Boolean).join(' · ');
};
/** A row that opens with a click anywhere on it; its name stays a button, for the keyboard and a screen reader. */
function openRow(row, id) {
  row.classList.add('is-clickable');
  row.addEventListener('click', () => openFill(id));
  return row;
}

function listView() {
  const box = el('div', 'ff-list');
  const bar = el('div', 'toolbar');
  const search = el('label', 'search-box');
  const input = Object.assign(document.createElement('input'), {type: 'search', placeholder: t('pagesFocusReports.searchFills'), value: state.text});
  input.setAttribute('aria-label', t('pagesFocusReports.searchFills'));
  search.append(icon('search'), input);
  const all = jobsOfRuns(state.runs, shared.allJobs);
  const outcomes = [...new Set(all.map(group => summary(group.last).outcome))].sort();
  const select = document.createElement('select');
  select.setAttribute('aria-label', t('pagesFocusReports.outcome'));
  select.append(Object.assign(el('option', '', t('pagesFocusReports.allOutcomes')), {value: ''}), ...outcomes.map(o => Object.assign(el('option', '', o), {value: o})));
  select.value = state.outcome;
  bar.append(search, select);
  const shown = filterJobs(all, state);
  const rows = shown.map(group => {
    const s = summary(group.last);
    const name = el('div', '');
    name.append(Object.assign(el('button', 'link', group.title), {type: 'button', title: t('pagesFocusReports.openFill')}));
    if (group.company) name.append(el('div', 'muted small', group.company));
    const row = tr(name, jobStage(group), pill(s.outcome, s.tone, {dot: true}), el('span', '', String(group.count)), el('span', '', filledWords(group.last)),
      el('span', 'muted', s.at ? runWhen(s.at) : ''));
    row.dataset.id = group.last.id;
    return openRow(row, group.last.id);
  });
  const keep = () => { const at = input.selectionStart; draw(); const again = host.querySelector('input[type=search]'); again?.focus(); again?.setSelectionRange(at, at); };
  input.addEventListener('input', () => { state.text = input.value; keep(); });
  select.addEventListener('change', () => { state.outcome = select.value; draw(); });
  const line = [t('pagesFormFills.jobs', {count: all.length}), listLine(state.runs, state.runs), state.runs.length >= LIMIT && t('pagesFormFills.latestOf', {count: LIMIT})].filter(Boolean).join(' · ');
  box.append(el('p', 'muted small', line), bar);
  if (rows.length) box.append(table([t('pagesFieldsStatus.job'), t('pagesFormFills.colNow'), t('pagesFormFills.colLast'), t('pagesFormFills.colTries'), t('pagesFormFills.colFilled'), t('pagesFieldsStatus.when')], rows));
  else box.append(el('p', 'empty', state.runs.length ? t('pagesFocusReports.noFillFilter') : t('pagesReadyReports.noFills')));
  return box;
}

const MARKS = {new: ['isNew', 'good'], changed: ['changed', 'info'], still: ['stillEmpty', 'warn']};
function valueCell(row) {
  if (!row.filled) return el('span', 'muted', t('pagesFormFills.leftEmpty'));
  if (row.value === null || row.value === '') return el('span', 'muted', t('pagesFormFills.notRecorded'));
  return el('span', 'ff-value', String(row.value));
}
function fieldsTable(run, before) {
  const rows = changedFields(run, before), values = rows.some(row => row.value !== null);
  const heads = [t('pagesFieldsStatus.field'), t(values ? 'pagesFormFills.value' : 'pagesFieldsStatus.result'), t('pagesFormFills.from'), ...(before ? [t('pagesFormFills.since')] : [])];
  return table(heads, rows.map(row => {
    const field = el('div', ''); field.append(el('b', '', row.label)); if (row.note && !row.filled) field.append(el('div', 'muted small', row.note));
    const value = el('div', '');
    value.append(values ? valueCell(row) : pill(row.filled ? t('pagesFocusReports.filled') : t('pagesFocusReports.left'), row.filled ? 'good' : 'warn'));
    if (row.low) value.append(' ', pill(t('pagesCommon.check'), 'warn'));
    const mark = MARKS[row.mark];
    return tr(field, value, el('span', 'muted', row.filled ? row.source : ''), ...(before ? [mark ? pill(t(`pagesFormFills.${mark[0]}`), mark[1]) : el('span', '')] : []));
  }));
}
function triesList(group, run) {
  const ul = el('ul', 'ff-tries');
  ul.append(...group.tries.map(one => {
    const s = summary(one);
    const button = Object.assign(el('button', `ff-try${one.id === run.id ? ' is-picked' : ''}`), {type: 'button'});
    button.setAttribute('aria-pressed', String(one.id === run.id));
    button.append(el('b', '', s.at ? runWhen(s.at) : ''), pill(s.outcome, s.tone, {dot: true}),
      el('span', 'muted small', [filledWords(one), durationOf(one), reopened(one) && t('pagesFormFills.reopened')].filter(Boolean).join(' · ')));
    button.addEventListener('click', () => openFill(one.id));
    const li = el('li', ''); li.append(button);
    return li;
  }));
  return ul;
}

function detailView(group, run) {
  const box = el('div', 'insight-card is-flat');
  box.dataset.id = run.id;
  const back = Object.assign(el('button', 'link', t('pagesFocusReports.allFills')), {type: 'button'});
  back.addEventListener('click', () => (previousIs('reports', 'fills') ? go('back') : closeFill()));
  const head = cardHead(group.company || hostOf(group.url), group.title, {badges: columnOf(group.job) ? [jobStage(group)] : []});
  if (run.url) {
    const open = Object.assign(el('button', 'link small', t('pagesSession.openForm')), {type: 'button', title: run.url});
    open.addEventListener('click', () => window.pilot.openExternal(run.url));
    const line = el('div', ''); line.append(open);
    head.append(line);
  }
  const backLine = el('div', ''); backLine.append(back);
  box.append(backLine, head);
  if (group.count > 1) box.append(section(t('pagesFormFills.tries'), triesList(group, run)));
  const before = group.tries[group.tries.findIndex(one => one.id === run.id) + 1] || null;
  if (fieldsOf(run).length) box.append(section(t('pagesFieldsStatus.fieldByField'), fieldsTable(run, before && fieldsOf(before).length ? before : null)));
  if (leftForYou(run).length) box.append(section(t('pagesFieldsStatus.leftYou'), list(leftForYou(run))));
  if (attachments(run).length) box.append(section(t('pagesFieldsStatus.attached'), list(attachments(run))));
  if (!fieldsOf(run).length && learnings(run).length) box.append(section(t('pagesFieldsStatus.learnings'), list(learnings(run))));
  if (steps(run).length) box.append(section(t('pagesFieldsStatus.steps'), table([t('pagesFieldsStatus.step'), t('pagesFieldsStatus.took')], steps(run).map(step => tr(el('span', '', step.step), el('span', 'muted', t('pagesFormFills.seconds', {s: step.seconds})))))));
  if (timeline(run).length) box.append(section(t('pagesFieldsStatus.sessionTimeline'), el('p', 'insight-source', timeline(run).join(' → '))));
  const numbersOf = sessionNumbers(run);
  if (numbersOf.length) box.append(numbers(numbersOf));
  if (state.reading.has(run.id)) box.append(el('p', 'muted', t('pagesFormFills.reading', {storeName: storeName()})));
  else if (state.full.get(run.id) === null) {
    const retry = Object.assign(el('button', 'secondary', t('pagesCommon.retry')), {type: 'button'});
    retry.addEventListener('click', () => { state.full.delete(run.id); draw(); });
    box.append(el('p', 'message error', t('pagesDynamicFocusInterviews.m185', {storeName: storeName(), plainError: ''})), retry);
  } else if (!fieldsOf(run).length && !isSession(run)) box.append(el('p', 'insight-source', t('pagesReadyReports.noFieldRecord')));
  return box;
}

// The opened try and the one before it are read whole, one read each, kept for the session: the list never reads a run's page.
async function readRun(run) {
  if (!run || run.fields?.data || state.full.has(run.id) || state.reading.has(run.id)) return;
  state.reading.add(run.id);
  const answer = await withTimeout(window.pilot.formFill(run.id), READ_TIMEOUT_MS);
  state.reading.delete(run.id);
  state.full.set(run.id, answer?.run || null);
  draw();
}
const whole = run => state.full.get(run.id) || run;

function draw() {
  if (!host) return;
  if (!state.runs) {
    host.replaceChildren(el('p', 'muted', t('pagesDynamicFocusInterviews.m184', {"storeName": storeName()})));
    return;
  }
  const picked = state.open && state.runs.find(item => item.id === state.open);
  if (!picked) { host.replaceChildren(listView()); return; }
  const found = jobsOfRuns(state.runs, shared.allJobs).find(one => one.tries.includes(picked));
  const before = found.tries[found.tries.indexOf(picked) + 1];
  const group = {...found, tries: found.tries.map(whole)};
  readRun(picked); readRun(before);
  host.replaceChildren(detailView(group, whole(picked)));
}

/** The one way into a fill's detail and back to the list (a row, a try, What we learned's chips, the window's history): drawn at once when the tab is up, else on its next draw. */
export function openFill(id) {
  visitPart('reports', id ? `fills/${id}` : 'fills', state.open ? `fills/${state.open}` : 'fills');
  showFill(id);
}
/** Draws one fill (or the list) without a new step: what Back shows. */
export function showFill(id) { state.open = id || null; if (state.runs) draw(); }
/** Back from a fill to the list, drawn at once; safe to call when none is open. */
export function closeFill() { openFill(null); }

// Mount point for the Reports page: draws into `container` (a plain div in its card) and refreshes; safe to call again.
export async function renderFormFills(container) {
  host = container;
  draw();
  state.list ||= withTimeout(window.pilot.formFills(), READ_TIMEOUT_MS).finally(() => { state.list = null; });
  const answer = await state.list;
  if (host !== container) return;
  if (answer?.error) {
    const retry = Object.assign(el('button', 'link', t('pagesCommon.retry')), {type: 'button'});
    retry.addEventListener('click', () => renderFormFills(container));
    host.replaceChildren(el('p', 'message error', t('pagesDynamicFocusInterviews.m185', {"storeName": storeName(), "plainError": plainError(answer.error)})),
      el('p', 'muted small', byStore(t('pagesReadyReports.fillsNotion'), t('pagesReadyReports.fillsLocal'))), retry);
    return;
  }
  state.runs = answer?.runs || [];
  if (state.open && !state.runs.some(run => run.id === state.open)) state.open = null;
  draw();
}
