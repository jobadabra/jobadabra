// The notifications history (owner, 14 Dec 2026, picture approved: "A, bell + drawer"): the menu's bell, with a dot only when something new came, and a drawer with one line per notice: icon, words, time, its button.
// Invariants: no filters, cards or details here (a line's button opens the place that holds them); it shares the one overlay slot with the job drawer and Recent activity. The list: lib/notice-history.js.
import {date as displayDate} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/notice-history.js';
import {icon} from '../icons.js';
import {buttonOf, byDay, iconOf} from '../notice-words.js';
import {claimOverlay, registerOverlay, releaseOverlay} from '../overlay-slot.js';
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
  const row = el('li', `notice-row${item.read ? '' : ' is-new'}`), words = el('span', 'notice-words');
  words.append(el('b', '', item.title), ...(item.body ? [' ', el('span', 'muted', item.body)] : []));
  words.title = [item.title, item.body].filter(Boolean).join('\n');   // the whole text of a cut line
  row.append(el('i', 'notice-new'), icon(iconOf(item, kind => KIND[kind]?.line)), words, el('span', 'muted notice-time', displayDate(new Date(item.at), {hour: '2-digit', minute: '2-digit'})));
  if (item.target) {
    const go = Object.assign(el('button', 'secondary', t(`noticeHistory.${buttonOf(item.target)}`)), {type: 'button'});
    go.addEventListener('click', async () => { take(await window.pilot.noticesRead(item.id)); openNotices(false); openTarget(item.target); });
    row.append(go);
  } else row.append(el('span', ''));
  return row;
}

function draw() {
  const groups = byDay(items).flatMap(({day, items: rows}) => [el('li', 'notice-day muted', dayLabel(day)), ...rows.map(line)]);
  $('notices-list').replaceChildren(...groups);
  $('notices-empty').hidden = items.length > 0;
  $('notices-read').hidden = !items.some(item => !item.read);
}

// The main process's answer: the list, and whether the bell shows its dot.
function take(answer) {
  items = answer?.items || [];
  const dot = !!answer?.dot, bell = $('nav-notices');
  bell.classList.toggle('has-new', dot);
  bell.title = t(dot ? 'noticeHistory.unread' : 'noticeHistory.title');
  bell.setAttribute('aria-label', bell.title);
  if (isOpen()) draw();
}

const isOpen = () => !$('notices-layer').hidden;
/** Opens or closes the drawer; opening takes the dot away. */
export async function openNotices(open) {
  if (open === isOpen()) return;
  if (open) claimOverlay('notices'); else releaseOverlay('notices');
  $('notices-layer').hidden = !open;
  $('nav-notices').setAttribute('aria-expanded', String(open));
  if (!open) return;
  draw();
  $('notices-close').focus({focusVisible: false});
  take(await window.pilot.noticesSeen());
}

/** Run once at start-up (app.js). */
export async function init() {
  registerOverlay('notices', {close: () => openNotices(false), open: () => openNotices(true)});
  $('nav-notices').addEventListener('click', () => openNotices(!isOpen()));
  for (const id of ['notices-close', 'notices-backdrop']) $(id).addEventListener('click', () => openNotices(false));
  $('notices-read').addEventListener('click', async () => take(await window.pilot.noticesRead('all')));
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && isOpen() && !event.defaultPrevented) openNotices(false); });
  window.pilot.onNotices(async () => take(await (isOpen() ? window.pilot.noticesSeen() : window.pilot.noticesList())));
  take(await window.pilot.noticesList());
}
