// The notifications history (owner, 14 Dec 2026, picture approved: "A, bell + drawer"): the menu's bell, with the number of unread lines, and a drawer with one line per notice: icon, words, time, "Mark as read" on an unread line under the pointer, its button.
// Invariants: no filters, cards or details here (a line's button opens the place that holds them); it shares the one overlay slot with the job drawer and Recent activity. The list: lib/notice-history.js.
import {date as displayDate} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/notice-history.js';
import {icon} from '../icons.js';
import {buttonOf, byDay, iconOf} from '../notice-words.js';
import {claimOverlay, escapesPanel, registerOverlay, releaseOverlay} from '../overlay-slot.js';
import {KIND} from './activity-basics.js';
import {$} from './core.js';
import {openTarget} from './open-target.js';

let items = [];
const el = (tag, className, text = '') => Object.assign(document.createElement(tag), {className, textContent: text});
const dayLabel = day => {
  const ago = Math.round((new Date(new Date().toDateString()) - new Date(day)) / 86400000);
  return ago === 0 ? t('pagesCommon.today') : ago === 1 ? t('pagesFieldsStatus.yesterday') : displayDate(new Date(day), {weekday: 'short', day: 'numeric', month: 'short'});
};

function line(item) {
  const row = el('li', `notice-row${item.read ? '' : ' is-new'}`), words = el('span', 'notice-words'), when = el('span', 'notice-when');
  when.append(el('span', 'muted notice-time', displayDate(new Date(item.at), {hour: '2-digit', minute: '2-digit'})));
  words.append(el('b', '', item.title), ...(item.body ? [' ', el('span', 'muted', item.body)] : []));
  row.append(el('i', 'notice-new'), icon(iconOf(item, kind => KIND[kind]?.line)), words, when);
  if (!item.read) {
    const mark = Object.assign(el('button', 'secondary notice-mark', t('noticeHistory.markOne')), {type: 'button'});
    mark.addEventListener('click', async () => take(await window.pilot.noticesRead(item.id)));
    when.append(mark);
  }
  if (item.target) {
    const go = Object.assign(el('button', 'secondary', t(`noticeHistory.${buttonOf(item.target)}`)), {type: 'button'});
    const open = async () => { take(await window.pilot.noticesRead(item.id)); openNotices(false); openTarget(item.target); };
    go.addEventListener('click', open);
    row.append(go);
    // Why (15 Dec 2026, owner: "let's add a slight hover on each notification. By clicking anywhere on it it will Open / See result"): the whole line is its button;
    // a press on one of its own buttons (Open, Mark as read) is that button's alone. The keyboard reaches it too: Tab, then Enter.
    row.classList.add('is-go');
    row.tabIndex = 0;
    row.addEventListener('click', event => { if (!event.target.closest?.('button')) open(); });
    row.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target === row) open(); });
  } else row.append(el('span', ''));
  return row;
}

function draw() {
  const groups = byDay(items).flatMap(({day, items: rows}) => [el('li', 'notice-day muted', dayLabel(day)), ...rows.map(line)]);
  $('notices-list').replaceChildren(...groups);
  $('notices-empty').hidden = items.length > 0;
  $('notices-read').hidden = !items.some(item => !item.read);
}

// The main process's answer: the list, and the bell's number.
function take(answer) {
  items = answer?.items || [];
  const unread = answer?.unread || 0, bell = $('nav-notices'), count = $('nav-notices-count');
  count.hidden = !unread;
  count.textContent = unread > 99 ? '99+' : String(unread);
  bell.title = unread ? t('noticeHistory.unread', {count: unread}) : t('noticeHistory.title');
  bell.setAttribute('aria-label', bell.title);
  if (isOpen()) draw();
}

const isOpen = () => !$('notices-layer').hidden;
/** Opens or closes the drawer; opening marks nothing as read. */
export async function openNotices(open) {
  if (open === isOpen()) return;
  if (open) claimOverlay('notices'); else releaseOverlay('notices');
  $('notices-layer').hidden = !open;
  $('nav-notices').setAttribute('aria-expanded', String(open));
  if (!open) return;
  draw();
  $('notices-close').focus({focusVisible: false});
  take(await window.pilot.noticesList());
}

/** Run once at start-up (app.js). */
export async function init() {
  registerOverlay('notices', {close: () => openNotices(false), open: () => openNotices(true)});
  $('nav-notices').addEventListener('click', () => openNotices(!isOpen()));
  for (const id of ['notices-close', 'notices-backdrop']) $(id).addEventListener('click', () => openNotices(false));
  $('notices-read').addEventListener('click', async () => take(await window.pilot.noticesRead('all')));
  document.addEventListener('keydown', event => { if (isOpen() && escapesPanel(event)) openNotices(false); });
  window.pilot.onNotices(async () => take(await window.pilot.noticesList()));
  take(await window.pilot.noticesList());
}
