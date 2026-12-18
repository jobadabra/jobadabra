// Keeps the Apply batch's row in Recent activity (pages/activity-batch-row.js draws it): at each list redraw and each batch change, from the window's batch state.
import {batchRowView, singleStartRow} from '../activity-batch.js';
import {drawBatchRow} from './activity-batch-row.js';
import {date as displayDate} from '../../i18n/format.js';
import {shared} from './shared.js';

let opener = () => {};   // the row's click: open Applying (pages/activity-render.js hands it in, so this module does not import the navigation)
/** Puts the batch's row at the top of Recent activity's list `list` (under its first day heading), or takes it away; called at each list redraw and each batch change. */
export function placeBatch(list = document.getElementById('activity-recent'), {open} = {}) {
  if (open) opener = open;
  if (!list) return;
  for (const node of list.querySelectorAll('.recent-batch')) node.remove();
  const rows = [batchRowView(shared.applyBatch, shared.applyBatchDone), ...[...shared.applyStarts.values()].map(start => singleStartRow(start))].filter(Boolean);
  const actions = {when: ms => displayDate(new Date(ms), {weekday: 'short', hour: '2-digit', minute: '2-digit'}), stop: () => window.pilot.applyBatchStop?.(), open: () => opener()};
  const items = rows.map(row => drawBatchRow(row, actions));
  const heading = list.querySelector('.recent-group');
  if (heading) heading.after(...items); else list.prepend(...items);
  const empty = list.querySelector('[data-empty-runs]');
  if (empty) empty.hidden = !!items.length;
  return items.length;
}
window.addEventListener('apply-batch-changed', () => placeBatch());   // a step, a stop or the end of the batch (pages/batch-dock.js, pages/jobs-apply.js)
