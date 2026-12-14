// Opens one item of the daily message by its opaque id (lib/daily-parts.js writes the links, pages/open-target.js hears them and says so with the event `open-item`).
import {focusItems, loadFocus, mailItems} from './focus.js';
import {openJobPanel} from './job-panel.js';
import {openLogFor} from './jobs.js';
import {openView} from './nav.js';
import {whichJob} from './reassign.js';

// "See it" or "Answer" in the daily message: the box that answers a question, else the job's own page. It only opens; every answer is still the person's press.
// An item answered meanwhile is in neither: the page the link names stays open.
async function openItem(id) {
  const bare = value => String(value || '').replace(/-/g, '');
  if (id.length === 16) {
    const job = await window.pilot.itemJob(id).catch(() => null);
    if (job) openJobPanel(job);
    return;
  }
  const has = item => [item.event_id, item.page_id].some(each => bare(each) === id);
  const question = () => focusItems().find(item => ['which_job', 'details'].includes(item.kind) && has(item));
  const find = () => question() || [...focusItems(), ...mailItems()].find(has);
  if (!find()) await loadFocus();   // not read yet, or read before this e-mail came
  const asks = question(), found = find();
  if (!found) return;
  if (!asks) { if (found.job_url) openJobPanel({url: found.job_url, title: found.job, company: found.company}); return; }
  // The box its card opens, not the card: Focus draws only its top suggestions, so the card may not be on the page.
  openView('focus');
  if (asks.kind === 'which_job') whichJob(asks); else openLogFor(asks.job_url, `${asks.company || asks.via || '—'} · ${asks.job}`);
}

// An event, not an import from open-target.js: startup.js imports that one, and every page imports startup.js.
export function init() {
  document.addEventListener('open-item', ({detail}) => openItem(detail).catch(error => console.error('item not opened', error)));
}
