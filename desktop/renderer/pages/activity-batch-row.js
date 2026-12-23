// Draws the Apply batch's row of Recent activity (renderer/activity-batch.js words it) in the list's own row shape, with its Stop and its open.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {icon} from '../icons.js';

/** One list item in Recent activity's own row shape (.recent-row), or null. `when(ms)` words a time; `stop()` and `open()` are the row's actions. */
export function drawBatchRow(row, {when, stop, open}) {
  if (!row) return null;
  const button = Object.assign(document.createElement('button'), {type: 'button', className: 'recent-row'});
  button.dataset.state = row.live ? 'busy' : row.pill[1] === 'good' ? 'ok' : 'warn';
  const words = el('span', 'run-words');
  const task = el('span', 'muted run-task');
  task.append(el('span', 'run-kind', row.name));
  words.append(el('b', 'run-what', row.what), task);   // what it did first, as every row (pages/activity-row.js)
  const time = el('span', 'run-time', row.at ? when(row.at) : '');
  if (row.stop) {
    const link = Object.assign(el('span', 'run-link', t('helperFlow.stop')), {tabIndex: 0});
    link.setAttribute('role', 'button');
    const go = event => { event.preventDefault(); event.stopPropagation(); stop(); };
    link.addEventListener('click', go);
    link.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') go(event); });
    time.replaceChildren(link);
  }
  button.append(el('span', `run-icon tone-${row.pill[1]}`, icon('layers')), words, time, pill(...row.pill));
  button.addEventListener('click', open);
  const item = Object.assign(document.createElement('li'), {className: 'recent-batch'});
  item.append(button);
  return item;
}

