// The drawer's status card (renderer/drawer-status.js words it): a round sign, the headline, one sentence, the time the app has been at it, and behind Details the path Filled → Send pressed → Site's answer.
import {el} from '../components.js';
import {icon} from '../icons.js';
import {$} from './core.js';
import {elapsedLabel} from '../drawer-status.js';
import {t} from '../../i18n/index.js';
import '../../i18n/screens-pages.js';

const MARKS = {done: 'tick', now: '', failed: 'close', todo: ''};
let ticker = 0;

const startedAt = new Map();   // session id -> when this window first saw the app at work on it, for a step that carries no time of its own
const opened = new Set();   // session ids whose Details the person opened: a redraw keeps them open

/** The round sign that tells the state, the card itself being neutral: a spinner while the app works, a green tick once sent, a red cross when not sent, "!" when it needs the person or is not confirmed. */
function sign(status) {
  const spins = status.busy || status.kind === 'working' || status.kind === 'reopening';
  const kind = spins ? 'spin' : {sent: 'good', refused: 'bad', yours: 'warn', unknown: 'warn'}[status.kind] || 'quiet';
  const mark = el('span', `status-sign is-${kind}`);
  mark.append(kind === 'spin' ? el('span', 'spinner') : kind === 'warn' ? el('b', '', '!') : icon({good: 'tick', bad: 'close'}[kind] || status.icon));
  return mark;
}

// Filled, Send pressed, Site's answer as a list, ticked only as far as the app really knows (drawer-status.js marks).
function steps(status) {
  const list = el('ol', 'status-path');
  list.append(...status.path.map(step => {
    const li = el('li', `is-${step.mark}`), dot = el('span', 'status-dot');
    if (status.busy && step.mark === 'now') dot.classList.add('spinner');
    else if (MARKS[step.mark]) dot.append(icon(MARKS[step.mark]));
    li.append(dot, el('span', 'status-step', step.label), el('span', 'status-when', step.time || ''));
    return li;
  }));
  return list;
}

/**
 * The top card of the drawer (owner's design A, 22 Dec 2026): sign, title and one line; the three steps behind Details. While the app works, its clock counts from `status.since`, or from when
 * the work was first seen. `watch`: the "Watch live" button of its corner, when there is one.
 */
export function statusBand(status, {id = '', watch = null} = {}) {
  if (!status.working) startedAt.delete(id); else if (!startedAt.has(id)) startedAt.set(id, status.since || Date.now());
  const since = status.working ? status.since || startedAt.get(id) : 0;
  const band = el('div', 'status-band');
  Object.assign(band.dataset, {kind: status.kind});
  band.setAttribute('role', 'status');
  const words = el('div', 'status-words'), head = el('div', 'status-head'), time = el('span', 'status-time', elapsedLabel(since));
  head.append(el('b', 'status-title', status.title), time);
  words.append(head, ...(status.text ? [el('p', 'status-text', status.text)] : []));
  const list = steps(status), more = el('button', 'status-more');
  const paint = () => {
    const open = opened.has(id);
    list.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
    more.replaceChildren(el('span', '', t(open ? 'pagesCommon.hideDetails' : 'pagesFindRow.details')), icon('chevron'));
  };
  more.type = 'button';
  more.addEventListener('click', () => { if (opened.has(id)) opened.delete(id); else opened.add(id); paint(); });
  paint();
  // Details only once Send was pressed (owner, 22 Dec 2026: "Yes, Details only after Send"): before that there is no step to tell.
  const pressed = status.path[1].mark !== 'todo';
  band.append(sign(status), words, el('span', 'status-corner'), ...(pressed ? [more, list] : []));
  if (watch) band.querySelector('.status-corner').append(watch);
  clearInterval(ticker);
  if (since) ticker = setInterval(() => { if (!time.isConnected) clearInterval(ticker); else time.textContent = elapsedLabel(since); }, 1000);
  return band;
}

/** The drawer's other lines follow the band: with one shown, the old status line is not said twice; while the app works, nothing under it offers the person's turn. null: no band (a Chrome session). */
export function bandShown(status) {
  const main = $('ss-main');
  $('ss-status-line').dataset.band = status ? '1' : '';   // a data mark: the page rewrites this line's classes at each draw
  main.classList.toggle('has-band', !!status);
  main.classList.toggle('is-app-working', !!status && (status.working || status.kind === 'sent'));
}
