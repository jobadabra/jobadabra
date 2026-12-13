// The one line that points at a feature the person has not tried, on the screen where it helps (owner, 13 Dec 2026; docs/superpowers/plans/2026-12-13-feature-discovery.md).
// Which one, and whether today: lib/feature-hints.js. Here: where the line sits, its words, and what its button starts. Nothing here submits, sends or turns anything on.
// A line in the page, never a pop-up. Not asked for while a dialog is open, during setup or while forms are being filled. Guard: integration/app/screen-feature-hints.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {scoreGain} from '../score-gain.js';
import {$} from './core.js';
import {openPrepEvent, showIvTab} from './interview-tabs.js';

const ICONS = {prep: 'file-text', review: 'search', record: 'mic', tailor: 'scissors', batch: 'send', match: 'scale', import: 'link', calendar: 'calendar'};
const OPENS = new Set(['prep', 'calendar']);   // "Open it": it is there already; the others start something
/** What the button does. `job`: the open job and the drawer's own doors {job, tailor(), check()}; `draft(id)`: opens a recording. */
const RUN = {
  prep: hint => openPrepEvent(hint.item),
  review: (hint, doors) => doors.draft?.(hint.draft),
  record: () => { const box = $('iv-consent-box'); box.scrollIntoView({block: 'center'}); $('iv-consent').focus(); },   // everyone's consent comes first; Record is beside it
  tailor: (_, doors) => doors.tailor(),
  match: (_, doors) => doors.check(),
  batch: () => $('apply-open').click(),
  import: () => $('import-open').click(),
  calendar: () => showIvTab('calendar'),
};
const ask = request => Promise.resolve(window.pilot.discovery?.(request)).catch(() => null);

/** The line for a hint ({feature, ...what its words need}); `done()` after either button. */
export function hintLine(hint, doors = {}, done = () => {}) {
  const {feature} = hint, line = el('section', 'alert tone-info feature-hint');
  line.dataset.hint = feature;
  const words = el('div', 'feature-hint-words');
  words.append(el('b', '', t(`pagesFeatureHints.${feature}Title`, hint)), el('p', '', t(`pagesFeatureHints.${feature}Text`, hint)));
  const press = (className, label, answer, run) => {
    const button = Object.assign(el('button', className, label), {type: 'button'});
    button.addEventListener('click', () => { void ask({ask: 'answer', feature, answer}); line.remove(); done(); run?.(); });
    return button;
  };
  const go = press('secondary', t(OPENS.has(feature) ? 'pagesFeatureHints.openIt' : 'pagesFeatureHints.tryIt'), 'opened', () => RUN[feature](hint, doors));
  go.dataset.feature = feature;   // feature-signals.js
  const actions = el('div', 'feature-hint-actions');
  actions.append(press('link', t('pagesFeatureHints.notNow'), 'not-now'), go);
  line.append(icon(ICONS[feature]), words, actions);
  return line;
}

let busy = () => false, draft = () => {};
const quiet = () => document.hidden || !!document.querySelector('dialog[open]') || $('app').hidden || !$('wizard').hidden || busy();

/** The hint for a place now, or null. */
export const hintAt = async (place, context = {}) => (quiet() ? null : ask({ask: 'hint', place, ...context}));

// Where the line sits on each page: right before this node. A recording's review is offered on the overview: on Recordings its own "Review & save" is beside it already.
const SPOTS = {jobs: () => $('jobs-suggestions').nextSibling, interviews: () => $('iv-glance')};
/** Draws a page's hint, or takes away the one that no longer holds. */
export function drawHint(place, hint) {
  if (place === 'job') { open.hint = hint; open.redraw?.(); return; }
  const before = SPOTS[place]();
  before.parentNode.querySelector(':scope > .feature-hint')?.remove();
  if (hint) SPOTS[place]().before(hintLine(hint, {draft}));
}
// The place in front of the person: the page's name, or Interviews' open tab (its overview is 'interviews').
function placeNow() {
  const page = document.querySelector('.view:not([hidden])')?.dataset.view || '';
  const tab = page === 'interviews' ? document.querySelector('[data-iv-panel]:not([hidden])')?.dataset.ivPanel : '';
  return tab && tab !== 'overview' ? tab : page;
}
let turn = 0;
async function look(place) {
  const mine = ++turn, hint = await hintAt(place);
  if (mine === turn && Object.hasOwn(SPOTS, place)) drawHint(place, hint);
}

// The job's panel redraws as its parts arrive, so its hint is asked for once per opening and kept here.
const open = {url: '', hint: null, redraw: null};
/** Asks for the opened job's hint and redraws the panel when there is one. */
export async function lookAtJob(job, redraw) {
  Object.assign(open, {url: job.url, hint: null, redraw});
  const gain = scoreGain(job);
  const hint = await hintAt('job', {url: job.url, ...(gain?.possible ? {from: job.fit, to: gain.to} : {})});
  if (hint && open.url === job.url) drawHint('job', hint);
}
/** The opened job's hint as a line for the top of the panel, or nothing: [] or [line]. */
export const jobHint = (job, doors) => (open.hint && open.url === job.url ? [hintLine(open.hint, doors, () => { open.hint = null; })] : []);

/** Binds the pages once. `filling()`: forms are being filled now; `openDraft(id)`: opens a recording's editor. */
export function init({filling, openDraft}) {
  busy = filling; draft = openDraft;
  const now = () => void look(placeNow());
  document.addEventListener('page-opened', now);
  document.addEventListener('iv-tab-shown', now);
  now();   // the page the app started on
}
