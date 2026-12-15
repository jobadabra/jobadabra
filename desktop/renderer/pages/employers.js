// Settings → Employers & job boards (a sidebar page until 4 Dec 2026): every employer and job board the person tracks, from the active store
// (lib/employers-handlers.js), as a library table like Interviews: search, kind / feed status / active filters, an Active switch per row
// (the next search reads or skips its feed), and the row's detail (notes, integration, research links) under it on click.
// Logic without a window: renderer/employers-view.js. Guarded by test/unit/renderer/employers-view.test.js, test/unit/main/employers-handlers.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {employerLabel} from '../../i18n/employer-labels.js';
import {el, pill} from '../components.js';
import {avatar} from '../jobs-view.js';
import {byStore, storeName} from '../store-words.js';
import {SORT_COLUMNS, day, detailLines, feedHelp, feedName, feedStatuses, feedTone, filterEmployers, metaLine, ownBoard, qualityHelp, researchLinks, statsLine} from '../employers-view.js';
import {drawHeader, loadSort, nextSort, saveSort, sortRows} from '../table-sort.js';
import {$, message as say, show} from './core.js';
import {settingRefused, settingSaved} from '../setting-save.js';
import {NO_PLACE} from '../targets.js';
import {skeletonRows} from './interview-practice.js';
import {gatedOut} from './notion-connect.js';
import {addBoardButton, offerWholeBoard} from './employers-board.js';
import {addPasteButton} from './employers-paste.js';

// A line above the table only while there is something to say (an empty .message keeps its height).
const message = (id, text, tone) => { say(id, text, tone); show($(id), !!text); };
let rows = null;          // the store's employers, null until read
const opened = new Set(); // rows whose detail is shown, by id
const SORT_KEY = 'employers-sort';
let sort = loadSort(SORT_KEY, SORT_COLUMNS, {key: 'name', dir: 'asc'});

const filters = () => ({text: $('emp-filter').value, kind: $('emp-kind').value, feed: $('emp-feed').value, active: $('emp-active').value});

function nameCell(row) {
  const who = el('div', 'lib-who');
  const logo = avatar(row.name || '?');
  const badge = el('span', 'logo', logo.initials);
  badge.style.setProperty('--hue', logo.hue);
  const lines = el('div', '');
  const name = Object.assign(el('button', 'link', row.name || t('pagesEmployers.unnamed')), {type: 'button', title: t('pagesEmployers.showNotes')});
  name.setAttribute('aria-expanded', String(opened.has(row.id)));
  name.addEventListener('click', () => { opened.has(row.id) ? opened.delete(row.id) : opened.add(row.id); render(); });
  lines.append(el('b', '', ''));
  lines.firstChild.append(name);
  const meta = metaLine(row);
  if (meta) lines.append(el('div', 'muted small', meta));
  who.append(badge, lines);
  return who;
}

function activeSwitch(row) {
  const label = Object.assign(el('label', 'switch'), {title: row.active ? t('pagesEmployers.activeHelp') : t('pagesEmployers.pausedHelp')});
  const input = Object.assign(document.createElement('input'), {type: 'checkbox', checked: !!row.active});
  input.setAttribute('aria-label', t('pagesShortActivity.m117', {"name": row.name}));
  input.addEventListener('change', async () => {
    input.disabled = true;
    const done = await window.pilot.employerActive(row.name, input.checked).catch(error => ({ok: false, error: error.message}));
    input.disabled = false;
    if (!done?.ok) { input.checked = !!row.active; settingRefused(done?.error || t('pagesDynamicCvData.m135', {"storeName": storeName()}), {target: NO_PLACE.itself}); return; }
    row.active = input.checked;
    settingSaved({body: t('pagesShortActivity.m118', {"name": row.name, "value2": row.active ? t('pagesEmployers.activeNext') : t('pagesEmployers.pausedSkip')}), target: NO_PLACE.itself});
    render();
  });
  label.append(input, el('span', '', ''));
  return label;
}

function detailRow(row) {
  const tr = el('tr', 'emp-detail');
  const td = el('td', '');
  td.colSpan = 7;
  const lines = el('div', 'muted small');
  lines.append(...detailLines(row).map(([label, value]) => { const line = el('div', ''); line.append(el('b', '', `${label}: `), String(value)); return line; }));
  const links = researchLinks(row);
  if (links.length) {
    const bar = el('div', 'chips');
    bar.append(...links.map(([label, url]) => {
      const link = Object.assign(el('button', 'link small', label), {type: 'button', title: url});
      link.addEventListener('click', () => window.pilot.openExternal(url));
      return link;
    }));
    lines.append(bar);
  }
  if (ownBoard(row)) {
    const actions = el('div', 'alert-actions'), remove = Object.assign(el('button', 'danger-outline small-button', t('pagesEmployers.boardRemove')), {type: 'button'});
    remove.addEventListener('click', async () => {
      remove.disabled = true;
      const done = await window.pilot.boardRemove(row.id).catch(error => ({ok: false, error: error.message}));
      if (!done?.ok) { remove.disabled = false; settingRefused(done?.error || t('pagesEmployers.removeFailed'), {target: NO_PLACE.itself}); return; }
      rows = rows.filter(each => each.id !== row.id);
      settingSaved({body: t('pagesEmployers.boardRemoved', {name: row.name}), target: NO_PLACE.itself});
      render();
    });
    actions.append(remove);
    lines.append(actions);
  }
  td.append(lines);
  tr.append(td);
  return tr;
}

function rowOf(row) {
  const tr = el('tr', '');
  tr.dataset.id = row.id;
  const cell = (...children) => { const td = el('td', ''); td.append(...children); tr.append(td); return td; };
  cell(nameCell(row));
  const kind = el('div', '');
  kind.append(pill(row.kind === 'Job board' ? t('pagesFieldsStatus.jobBoard') : employerLabel(row.kind) || t('pagesEmployers.employer'), row.kind === 'Job board' ? 'violet' : 'neutral'));
  if (row.tier === 'Tier 1') kind.append(' ', pill(t('pagesEmployers.tier'), 'signal'));
  cell(kind);
  const feed = el('div', '');
  if (row.feed_status) {
    const chip = Object.assign(el('span', 'tip'), {tabIndex: 0});
    chip.dataset.tip = feedHelp(row.feed_status);
    chip.append(pill(employerLabel(row.feed_status), feedTone(row.feed_status), {dot: true}));
    feed.append(chip);
  }
  const name = feedName(row);
  if (name) feed.append(el('div', 'muted small', name));
  cell(feed);
  const none = row.quality === null || row.quality === undefined || row.quality === '';
  const quality = el('span', none ? '' : 'tip', none ? '–' : String(row.quality));
  if (!none) { quality.tabIndex = 0; quality.dataset.tip = qualityHelp(row); }
  cell(quality);
  cell(el('span', 'muted is-nowrap', employerLabel(row.origin) || '–'));
  cell(el('span', 'muted', day(row.checked) || '–'));
  cell(activeSwitch(row));
  return opened.has(row.id) ? [tr, detailRow(row)] : [tr];
}

export function render() {
  if (!rows) return;
  drawHeader($('emp-head'), SORT_COLUMNS, sort, key => { sort = nextSort(sort, key, SORT_COLUMNS); saveSort(SORT_KEY, sort); render(); });
  const shown = sortRows(filterEmployers(rows, filters()), sort, SORT_COLUMNS);
  $('emp-stats').textContent = rows.length ? statsLine(rows, shown) : byStore(t('pagesEmployers.employersNotion'), t('pagesEmployers.employersBoards'));
  $('emp-rows').replaceChildren(...shown.flatMap(rowOf));
  // The table box clips: a tip in the last two rows (of 3 or more) opens upward, where there is room.
  const trs = [...$('emp-rows').querySelectorAll('tr[data-id]')];
  if (trs.length >= 3) for (const tr of trs.slice(-2)) for (const tip of tr.querySelectorAll('.tip')) tip.dataset.up = '';
  show($('emp-empty'), !shown.length);
  $('emp-empty').textContent = rows.length ? t('pagesEmployers.noEmployerFilter')
    : t('pagesEmployers.noEmployers');
}

export async function loadEmployers() {
  if (gatedOut('employers')) return;   // behind the Notion gate: nothing reads it (#410)
  if (!rows) $('emp-rows').replaceChildren(...skeletonRows(4));
  $('emp-stats').textContent = rows ? t('pagesCommon.refreshing') : t('pagesDynamicCvData.m136', {"storeName": storeName()});
  const answer = await window.pilot.employers();
  if (answer?.error) {
    rows = rows || [];
    $('emp-stats').textContent = '';
    message('emp-message', t('pagesDynamicCvData.m137', {"storeName": storeName(), "error": answer.error}), 'error');
    $('emp-rows').replaceChildren();
    show($('emp-empty'), false);
    return;
  }
  rows = answer?.employers || [];
  message('emp-message', '');
  const select = $('emp-feed'), keep = select.value;
  select.replaceChildren(el('option', '', t('pagesEmployers.anyFeed')), ...feedStatuses(rows).map(status => Object.assign(el('option', '', employerLabel(status)), {value: status})));
  select.firstChild.value = '';
  select.value = feedStatuses(rows).includes(keep) ? keep : '';
  render();
}

// Run at start-up (app.js calls each page's init in turn).
export function init() {
  for (const id of ['emp-filter', 'emp-kind', 'emp-feed', 'emp-active']) $(id).addEventListener('input', render);
  $('emp-refresh').addEventListener('click', loadEmployers);
  addPasteButton();
  addBoardButton(found => { settingSaved({body: t('pagesEmployers.boardAdded', {name: found.name}), target: NO_PLACE.itself}); void loadEmployers(); });
  offerWholeBoard();
}
