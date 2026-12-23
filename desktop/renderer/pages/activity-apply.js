// The run panel's card of an ended Apply batch or scheduled Apply run (owner, 23 Dec 2026): one row per job with its state and why, then how many more there are. And where its one button goes.
// Words and states come from renderer/apply-run-model.js; the rows are the shared .item-rows. Guard: integration/app/screen-apply-runs.test.js.
import {el, pill} from '../components.js';
import {$} from './core.js';

function jobRow({title, company, label, tone, reason, url}) {
  const row = el('li', ''), words = el('div', 'item-words'), name = el('b', '');
  if (url) {
    const link = Object.assign(el('a', 'link', title), {href: url, target: '_blank', rel: 'noopener'});
    name.append(link);
  } else name.textContent = title;
  words.append(name, ...(company ? [el('span', 'muted', company)] : []), ...(reason ? [el('span', 'muted', reason)] : []));
  row.append(words, pill(label, tone));
  return row;
}
/** Draws `view` (applyRunView) in the panel's card; an older scheduled run has no names and draws nothing. -> whether it drew. */
export function renderApplyCard(view, target = $('activity-card')) {
  if (!view.rows.length) { target.replaceChildren(); return false; }
  const list = el('ul', 'item-rows apply-run-jobs');
  list.append(...view.rows.map(jobRow));
  target.replaceChildren(list, ...(view.more ? [el('p', 'muted', view.more)] : []));
  return true;
}
const GO = {applying: openView => openView('sessions'), jobs: openView => openView('jobs'), ready: () => document.dispatchEvent(new Event('open-ready-tab')),
  schedules: () => document.dispatchEvent(new Event('open-schedules')), again: () => window.dispatchEvent(new Event('apply-batch-again'))};
/** The panel's button of such a run: where its next step is done (apply-run-model.js next.go). `openView`: pages/nav.js's, passed in so this file joins no import cycle. */
export const goApply = (go, openView) => GO[go]?.(openView);
