// The Find jobs progress row on Jobs (owner, 9 Dec 2026, sketch "Find jobs progress: one compact row"): one line, never taller: its state mark, a title, a thin bar
// while it runs, the run's numbers, and its actions at the right (Live updates ▾ · Stop; Details · Show N new · ×; Details · Try again), then ⤢ to open the full card
// (owner, 9 Dec 2026: "add this compact version, that can be expanded in what we have as a current"). Live updates opens the log
// under the row: four lines at most, newest on top. Words: renderer/find-row-model.js. Drawn into #find-card by pages/jobs-find.js. Guarded by: test/unit/renderer/find-row.test.js.
import '../../i18n/screens-pages.js';
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {number} from '../../i18n/format.js';
import {el, liveRows} from '../components.js';
import {icon} from '../icons.js';
import {wand} from '../magic.js';

const MARKS = {done: 'tick', failed: 'close'};   // problems and refused: a "!" (warn), drawn as text
let logOpen = false;   // the Live updates fold: closed by default (the row never grows), the choice kept across the card's redraws

const action = (text, onclick, className) => Object.assign(el('button', `small ${className}`, text), {type: 'button', onclick});
// A secondary icon-only button with its words as tooltip and label (docs/rules/desktop-ui.md: icons alone only on secondary buttons).
function iconButton(name, words, onclick, className) {
  const node = action('', onclick, `secondary icon-btn ${className}`);
  node.append(icon(name));
  node.title = node.ariaLabel = words;
  return node;
}

/** The full card's own controls when it is the row expanded (pages/jobs-find.js): collapse back to the row, and × on a finished search. */
export function rowTools(row, on = {}) {
  const tools = el('span', 'find-row-tools');
  if (on.collapse) tools.append(iconButton('chevron', t('pagesFindRow.collapse'), on.collapse, 'find-row-collapse'));
  if (row.actions?.dismiss && on.dismiss) tools.append(iconButton('close', t('pagesFindRow.dismiss'), on.dismiss, 'find-row-dismiss'));
  return tools;
}

function mark(kind) {
  if (kind === 'running' || kind === 'starting') return Object.assign(el('span', 'spinner find-row-mark'), {ariaHidden: 'true'});
  const node = el('span', `find-row-mark is-${kind}`);
  node.ariaHidden = 'true';
  node.append(MARKS[kind] ? icon(MARKS[kind]) : '!');
  return node;
}

function bar(model) {
  const track = el('span', model.sliding ? 'find-row-bar is-sliding' : 'find-row-bar'), fill = el('span');
  if (!model.sliding) fill.style.width = `${model.percent}%`;
  track.append(fill);
  track.ariaHidden = 'true';
  return track;
}

// "Employers 27 of 80 · Job boards 1 of 4 · +6 jobs so far · +2 later": each part a label and its value in bold; a warning in the warn ink.
function parts(row) {
  const box = el('span', 'find-row-parts');
  row.parts.forEach((part, i) => {
    if (i) box.append(el('span', 'find-row-sep', '·'));
    const node = el('span', `find-row-part${part.strong ? ' is-strong' : ''}${part.tone ? ` tone-${part.tone}` : ''}`);
    node.append(part.label);
    if (part.value) node.append(' ', el('b', '', part.value));
    box.append(node);
  });
  if (row.later.length) {
    const later = el('span', 'find-row-later', t('pagesFindRow.later', {amount: number(row.later.length)}));
    later.title = t('pagesFindRow.laterTitle', {names: row.later.join(' · ')});
    later.tabIndex = 0;
    box.append(el('span', 'find-row-sep', '·'), later);
  }
  box.title = box.textContent;   // cut at a narrow width: the whole line on hover
  return box;
}

/**
 * Draw `row` (find-row-model.js findRow) into `card`. `on`: {stop(button), details(), show(), dismiss(), retry(), retryLabel} as the state needs;
 * `stoppable`: the running search can be stopped from this Mac (stop-task.js showStop).
 */
export function drawRow(card, row, on = {}, {stoppable = false} = {}) {
  card.className = `card find-card find-row row-${row.kind}`;   // row-*, not is-*: the old card's is-done flex rules stay out
  const line = el('div', 'find-row-line');
  line.append(mark(row.kind), el('b', 'find-row-title', row.title));
  if (row.bar) line.append(bar(row.bar));
  line.append(parts(row));
  const actions = el('span', 'find-row-actions');
  let log = null;
  if (row.kind === 'running' || row.kind === 'starting') {
    const toggle = Object.assign(el('button', 'find-live-toggle', t('pagesJobs.liveUpdates')), {type: 'button'});
    toggle.setAttribute('aria-expanded', String(logOpen));
    log = el('ul', 'run-card-rows find-row-log');
    // newest on top: the rows as Recent activity draws them (the newest marked live), turned upside down
    log.append(...liveRows([...row.log].reverse()).reverse());
    log.hidden = !logOpen || !row.log.length;
    toggle.disabled = !row.log.length;
    toggle.onclick = () => { logOpen = !logOpen; toggle.setAttribute('aria-expanded', String(logOpen)); log.hidden = !logOpen; };
    actions.append(toggle);
    if (stoppable && on.stop) { const stop = action(t('helperFlow.stop'), () => on.stop(stop), 'secondary find-row-stop'); actions.append(stop); }
  }
  if (on.report) actions.append(action(t('pagesReport.searchTitle'), on.report, 'secondary find-row-report'));   // a search with few jobs, or one that failed (pages/report.js)
  if (row.actions?.details && on.details) actions.append(wand(action(t('pagesReport.fullReport'), on.details, 'secondary find-row-details')));
  if (row.actions?.show && on.show) actions.append(wand(action(t('pagesFindRow.showNew', {amount: number(row.actions.show)}), on.show, 'primary find-row-show')));
  if (row.actions?.retry && on.retry) actions.append(wand(action(on.retryLabel || t('pagesCommon.tryAgainShort'), on.retry, 'secondary find-row-retry')));   // starts a search: an AI action
  if (on.expand) actions.append(iconButton('maximize', t('pagesFindRow.expand'), on.expand, 'find-row-expand'));
  if (row.actions?.dismiss && on.dismiss) actions.append(iconButton('close', t('pagesFindRow.dismiss'), on.dismiss, 'find-row-dismiss'));
  line.append(actions);
  card.replaceChildren(line, ...(log ? [log] : []));
}
