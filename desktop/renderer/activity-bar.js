// Draws the bottom bar from its view (bar-view.js): only what changed is touched, so a count moves in place and the line fades only when the story changes (owner, 23 Dec 2026).
// Free of the pages (no import cycle): the presses come in from pages/activity.js. Its last finished story is kept on this computer, for the first moment after a start.
import {el} from './components.js';
import {icon} from './icons.js';

const $ = id => document.getElementById(id);
const KEPT = 'statusBar';
let drawn = null;
/** The view on screen (its action and key), or null before the first draw. */
export const barNow = () => drawn;
const say = (id, words) => { if ($(id).textContent !== words) $(id).textContent = words; };

/** Put `view` on the bar. `state`: busy while something runs, for the tests and the first paint. */
export function drawBar(view) {
  const was = drawn;
  drawn = view;
  $('activity').dataset.state = view.icon === 'spin' ? 'busy' : view.tone;
  if (was?.icon !== view.icon || was?.tone !== view.tone) {
    $('activity-dot').className = `bar-tile tone-${view.tone}`;
    $('activity-dot').replaceChildren(view.icon === 'spin' ? el('span', 'spinner') : icon(view.icon));
  }
  say('activity-title', view.title);
  say('activity-step', view.detail);
  $('activity-title').title = view.title;
  if (was && was.key !== view.key) fade();
  $('activity-progress').hidden = view.percent == null;
  if (view.percent != null) $('activity-progress').firstElementChild.style.width = `${view.percent}%`;
  $('activity-more').hidden = !view.more; say('activity-more', view.more || '');
  $('activity-act').hidden = !view.action; say('activity-act', view.action?.label || '');
  $('activity-meta').hidden = !view.next;
  if (view.next) { say('activity-next-name', view.next.name); say('activity-next-when', view.next.when); }
}
// The new story fades in once; restarted by taking the class off and reading the layout.
function fade() {
  const words = $('activity-words');
  words.classList.remove('fresh'); void words.offsetWidth; words.classList.add('fresh');
}
/** Keep the story for the next start, never a running one (a spinner over nothing) nor what runs next ("in 20 min" is wrong by then). */
export function keepBar(view) {
  if (view.icon === 'spin') return;
  try { localStorage.setItem(KEPT, JSON.stringify({...view, action: null, more: '', next: null})); } catch {}
}
/** At a start, the story from last time until the runs are read; nothing when there is none, or one from an older app. */
export function showKeptBar() {
  if (drawn) return;
  try { const kept = JSON.parse(localStorage.getItem(KEPT) || 'null'); if (kept?.title && kept.icon && kept.tone) drawBar(kept); } catch {}
}
const OPENED = 'barOpened', OPENED_MAX = 60;
let opened = null;
/** The ids of the runs already opened: the bar stops telling them, also after a restart. */
export function openedRuns() {
  if (!opened) { try { opened = new Set(JSON.parse(localStorage.getItem(OPENED) || '[]')); } catch { opened = new Set(); } }
  return opened;
}
/** Remember that run `id` was opened (its panel was seen, or its button pressed). */
export function markOpened(id) {
  if (id == null || openedRuns().has(id)) return;
  opened = new Set([...opened, id].slice(-OPENED_MAX));
  try { localStorage.setItem(OPENED, JSON.stringify([...opened])); } catch {}
}
