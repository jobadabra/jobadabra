// The drawer's status band (renderer/drawer-status.js words it): a large icon in a tinted circle, the headline, one sentence, the time the app has been at it, and the path Filled → Send pressed → Site's answer.
import {el} from '../components.js';
import {icon} from '../icons.js';
import {$} from './core.js';
import {elapsedLabel} from '../drawer-status.js';
import {statusMark} from '../status-mark.js';

const MARKS = {done: 'tick', now: 'chevron', failed: 'close', todo: ''};
let ticker = 0;

/** The band for `status`; its clock counts from `status.since` while it is on the screen. */
export function statusBand(status) {
  const band = el('div', `status-band tone-${status.tone}`);
  Object.assign(band.dataset, {kind: status.kind});
  band.setAttribute('role', 'status');
  const words = el('div', 'status-words'), head = el('div', 'status-head'), time = el('span', 'status-time', elapsedLabel(status.since));
  head.append(el('b', 'status-title', status.title), time);
  words.append(head, ...(status.text ? [el('p', 'status-text', status.text)] : []));
  const path = el('ol', 'status-path');
  path.append(...status.path.map(step => {
    const li = el('li', `is-${step.mark}`), dot = el('span', 'status-dot');
    if (MARKS[step.mark]) dot.append(icon(MARKS[step.mark]));
    li.append(dot, el('span', '', step.label));
    return li;
  }));
  band.append(statusMark(status), words, path);
  clearInterval(ticker);
  if (status.since) ticker = setInterval(() => { if (!time.isConnected) clearInterval(ticker); else time.textContent = elapsedLabel(status.since); }, 1000);
  return band;
}

/** The drawer's other lines follow the band: with one shown, the old status line is not said twice; while the app works, nothing under it offers the person's turn. null: no band (a Chrome session). */
export function bandShown(status) {
  const main = $('ss-main');
  $('ss-status-line').dataset.band = status ? '1' : '';   // a data mark: the page rewrites this line's classes at each draw
  main.classList.toggle('has-band', !!status);
  main.classList.toggle('is-app-working', !!status && (status.working || status.kind === 'sent'));
}
