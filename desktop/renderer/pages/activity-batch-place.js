// Keeps the Apply batch's row in Recent activity (pages/activity-batch-row.js draws it): at each list redraw and each batch change, from the window's batch state.
import {batchRowView} from '../activity-batch.js';
import {drawBatchRow} from './activity-batch-row.js';
import {date as displayDate} from '../../i18n/format.js';
import {shared} from './shared.js';

let opener = () => {};   // the row's click: open Applying (pages/activity-render.js hands it in, so this module does not import the navigation)
/** Puts the batch's row at the top of Recent activity's list `list` (under its first day heading), or takes it away; called at each list redraw and each batch change. */
export function placeBatch(list = document.getElementById('activity-recent'), {open} = {}) {
  if (open) opener = open;
  if (!list) return;
  list.querySelector('.recent-batch')?.remove();
  const item = drawBatchRow(batchRowView(shared.applyBatch, shared.applyBatchDone), {when: ms => displayDate(new Date(ms), {weekday: 'short', hour: '2-digit', minute: '2-digit'}), stop: () => window.pilot.applyBatchStop?.(), open: () => opener()});
  if (!item) return;
  const heading = list.querySelector('.recent-group');
  if (heading) heading.after(item); else list.prepend(item);
}
window.addEventListener?.('apply-batch-changed', () => placeBatch());   // a step, a stop or the end of the batch (pages/batch-dock.js, pages/jobs-apply.js)
