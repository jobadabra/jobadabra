// The drawer's status band (renderer/drawer-status.js words it): a large icon in a tinted circle, the headline, one sentence, the time the app has been at it, and the path Filled → Send pressed → Site's answer.
import {el} from '../components.js';
import {icon} from '../icons.js';
import {$} from './core.js';
import {elapsedLabel} from '../drawer-status.js';
import {statusMark} from '../status-mark.js';

const MARKS = {done: 'tick', now: 'chevron', failed: 'close', todo: ''};
let ticker = 0;

const startedAt = new Map();   // session id -> when this window first saw the app at work on it, for a step that carries no time of its own

/** The band for `status` of session `id`; while the app works, its clock counts from `status.since`, or from when the work was first seen. `watch`: the quiet "Watch live" button of its corner, when there is one. */
export function statusBand(status, {id = '', watch = null} = {}) {
  if (!status.working) startedAt.delete(id); else if (!startedAt.has(id)) startedAt.set(id, status.since || Date.now());
  const since = status.working ? status.since || startedAt.get(id) : 0;
  const band = el('div', `status-band tone-${status.tone}`);
  Object.assign(band.dataset, {kind: status.kind});
  band.setAttribute('role', 'status');
  const words = el('div', 'status-words'), head = el('div', 'status-head'), time = el('span', 'status-time', elapsedLabel(since));
  head.append(el('b', 'status-title', status.title), time);
  if (watch) head.append(watch);
  words.append(head, ...(status.text ? [el('p', 'status-text', status.text)] : []));
  const path = el('ol', 'status-path');
  path.append(...status.path.map(step => {
    const li = el('li', `is-${step.mark}`), dot = el('span', 'status-dot'), label = el('span', 'status-step', step.label);
    if (MARKS[step.mark]) dot.append(icon(MARKS[step.mark]));
    li.append(dot, label);
    // Under its own words and out of the flow (owner, 22 Dec 2026: "put the time below"): the card's bottom padding holds it, so no state is taller for it (A171).
    if (step.time) label.append(el('small', 'status-when', step.time));
    return li;
  }));
  band.append(statusMark(status), words, path);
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
