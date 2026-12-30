// The one line that points at a feature the person has not tried, on the screen where it helps (owner, 13 Dec 2026; docs/superpowers/plans/2026-12-13-feature-discovery.md).
// Which one, and whether today: lib/feature-hints.js. Here: where the line sits, its words, and what its button starts. Nothing here submits, sends or turns anything on.
// A line in the page, never a pop-up. Not asked for while a dialog is open, during setup or while forms are being filled. Guard: integration/app/screen-feature-hints.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {languageName} from '../match-groups.js';
import {scoreGain} from '../score-gain.js';
import {canTailor} from '../tailor-run.js';
import {$} from './core.js';
import {openPrepEvent, showIvTab} from './interview-tabs.js';
import {stopsNow} from './mini-tours.js';
import {onSettingsPage} from './open-hooks.js';
import {createUpdateNotice, updatedToast} from '../updated-toast.js';
import {newsCard} from './whats-new.js';

const ICONS = {prep: 'file-text', review: 'search', record: 'mic', tailor: 'scissors', batch: 'send', match: 'scale', import: 'link', calendar: 'calendar', fact: 'user', backup: 'database'};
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
  fact: (hint, doors) => doors.addFact?.(hint),
  backup: (_, doors) => doors.chooseBackup?.(),   // Settings' own card, and its folder picker
};
const titleOf = hint => t(`pagesFeatureHints.${hint.feature}Title${hint.fact ? `_${hint.fact}` : ''}`, hint);
const capital = word => word.charAt(0).toLocaleUpperCase() + word.slice(1);   // it starts the line; French or Russian write a language small
// What has no other copy: with Notion the CV and the answers are there too, so the line must not say they would be gone.
const backupText = ({local, cloud}) => [local ? 'backupLocalText' : 'backupNotionText', ...(cloud ? ['backupCloudText'] : []), ...(local ? [] : ['backupNotionStays'])].map(key => t(`pagesFeatureHints.${key}`)).join(' ');
const textOf = hint => (hint.feature === 'backup' ? backupText(hint) : hint.language ? t('pagesFeatureHints.factLanguageText', {...hint, language: capital(languageName(hint.language))}) : t(`pagesFeatureHints.${hint.feature}Text`, hint));
const label = hint => (hint.feature === 'backup' ? t('pagesBackupPlace.choose') : t(OPENS.has(hint.feature) ? 'pagesFeatureHints.openIt' : hint.feature === 'fact' ? 'pagesFeatureHints.addIt' : 'pagesFeatureHints.tryIt'));
const ask = request => Promise.resolve(window.pilot.discovery?.(request)).catch(() => null);

/** The line for a hint ({feature, ...what its words need}); `done()` after either button. */
export function hintLine(hint, doors = {}, done = () => {}) {
  const {feature} = hint, line = el('section', 'alert tone-info feature-hint');
  line.dataset.hint = feature;
  const words = el('div', 'feature-hint-words');
  words.append(el('b', '', titleOf(hint)), el('p', '', textOf(hint)));
  const press = (className, text, answer, run) => {
    const button = Object.assign(el('button', className, text), {type: 'button'});
    button.addEventListener('click', () => { void ask({ask: 'answer', feature, answer}); line.remove(); done(); run?.(); });
    return button;
  };
  const go = press('secondary', label(hint), 'opened', () => RUN[feature](hint, doors));
  go.dataset.feature = feature;   // feature-signals.js
  const actions = el('div', 'feature-hint-actions');
  actions.append(press('link', t(feature === 'backup' ? 'pagesFeatureHints.hide' : 'pagesFeatureHints.notNow'), 'not-now'), go);
  line.append(icon(ICONS[feature]), words, actions);
  return line;
}

let busy = () => false, draft = () => {}, doors = {};
const unseen = () => document.hidden || !!document.querySelector('dialog[open]') || $('app').hidden || !$('wizard').hidden;   // nothing shown now would be seen
/** Nothing may come up by itself now: it would not be seen, or forms are being filled. */
export const quiet = () => unseen() || !!document.querySelector('.menu-tour') || busy();

/** The hint for a place now, or null. */
export const hintAt = async (place, context = {}) => (quiet() ? null : ask({ask: 'hint', place, ...context}));

// Where the line sits on each page: right before this node. A recording's review is offered on the overview: on Recordings its own "Review & save" is beside it already.
const SPOTS = {jobs: () => $('jobs-suggestions').nextSibling, interviews: () => $('iv-glance'), focus: () => document.querySelector('.view[data-view="focus"] .focus-grid')};
/** Draws a page's hint, or takes away the one that no longer holds. */
export function drawHint(place, hint) {
  if (place === 'job') { open.hint = hint; open.redraw?.(); return; }
  const before = SPOTS[place]();
  before.parentNode.querySelector(':scope > .feature-hint')?.remove();
  if (hint) SPOTS[place]().before(hintLine(hint, {draft, addFact: doors.addFact, chooseBackup: doors.chooseBackup}));
}
// The place in front of the person: the page's name, or Interviews' open tab (its overview is 'interviews').
function placeNow() {
  const page = document.querySelector('.view:not([hidden])')?.dataset.view || '';
  if (page === 'settings') return document.querySelector('[data-settings-page]:not([hidden])')?.dataset.settingsPage === 'profile' ? 'profile' : page;
  const tab = page === 'interviews' ? document.querySelector('[data-iv-panel]:not([hidden])')?.dataset.ivPanel : '';
  return tab && tab !== 'overview' ? tab : page;
}
const SETTLE_MS = 600;   // Why (13 Dec 2026): a page fills in after it opens; a stop is looked for once its parts are there
/** Walks the place's mini-tour when it is due. `still()`: the person is still there. -> true when it started. */
async function tourAt(place, still) {
  await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
  const stops = still() && !quiet() ? stopsNow(place) : [];
  if (!stops.length || !await ask({ask: 'tour', place}) || !still()) return false;
  void ask({ask: 'toured', place, answer: 'shown'});
  doors.tour({own: stops, ended: answer => void ask({ask: 'toured', place, answer})});
  return true;
}
/** Draws "New in this version" on Focus, or takes away yesterday's. `ids`, `page`: for a picture or a test; else the app is asked. */
export async function drawNews(ids = null, page = null) {
  const now = ids || (quiet() ? [] : await ask({ask: 'news'})) || [], grid = document.querySelector('.view[data-view="focus"] .focus-grid');
  const build = now.length && !page ? await window.pilot.buildState().catch(() => null) : null;   // asked before the old card goes: the swap is one step, so no moment without a card and never two
  grid.parentNode.querySelector(':scope > .news-card')?.remove();
  const card = newsCard(now, doors.open, () => void ask({ask: 'news-done'}), page || (build?.whatsNew ? {version: build.version, url: build.whatsNew} : null));
  if (card) { grid.before(card); notice.cardDrawn(!!card.querySelector('.news-more')); }
}
const pageOfVersion = async () => !!(await window.pilot.buildState().catch(() => null))?.whatsNew;
const notice = createUpdateNotice({quiet: unseen, hasPage: pageOfVersion, toast: update => doors.toast(updatedToast(update))});
/** The first start after an update: its link is on the card, or in a toast when no card is due (updated-toast.js createUpdateNotice). `given`: for a picture or a test; else the app is asked. */
export async function tellUpdate(given = null) {
  notice.hold(given || await ask({ask: 'updated'}));
  await notice.tell();
}
// The person is back (the window shown, a dialog closed): a link that waited comes now.
async function backAgain() {
  if (!notice.waits() || unseen()) return;
  if (placeNow() === 'focus') await drawNews();
  await notice.tell();
}
let turn = 0;
async function look(place) {
  const mine = ++turn;
  if (place === 'focus') await drawNews();   // what is new goes first: it takes the day, and then no hint is given
  if (await tourAt(place, () => mine === turn)) return;
  const hint = mine === turn ? await hintAt(place) : null;
  if (mine === turn && Object.hasOwn(SPOTS, place)) drawHint(place, hint);
}

// The job's panel redraws as its parts arrive, so its hint is asked for once per opening and kept here.
const open = {url: '', hint: null, redraw: null};
/** Asks for the opened job's hint and redraws the panel when there is one. */
export async function lookAtJob(job, redraw) {
  Object.assign(open, {url: job.url, hint: null, redraw});
  if (await tourAt('job', () => open.url === job.url && !$('job-drawer-layer').hidden)) return;
  const gain = canTailor(job) ? null : scoreGain(job);   // Why (owner, 13 Dec 2026): the pill and the bar's button already say Tailor CV on such a job; the hint there would be a third
  const hint = await hintAt('job', {url: job.url, ...(gain?.possible ? {from: job.fit, to: gain.to} : {})});
  if (hint && open.url === job.url) drawHint('job', hint);
}
/** The opened job's hint as a line for the top of the panel, or nothing: [] or [line]. */
export const jobHint = (job, doors) => (open.hint && open.url === job.url ? [hintLine(open.hint, doors, () => { open.hint = null; })] : []);

/** Binds the pages once. `filling()`: forms are being filled now; `openDraft(id)`: opens a recording's editor; `rest`: {toast (startup.js toastMessage; importing it here would be a cycle), tour (menu.js showTour), addFact(hint), chooseBackup(), open: {view, applying}}. */
export function init({filling, openDraft, ...rest}) {
  busy = filling; draft = openDraft; doors = rest;
  const now = () => void look(placeNow()).then(() => notice.tell());
  document.addEventListener('page-opened', now);
  document.addEventListener('iv-tab-shown', now);
  document.addEventListener('visibilitychange', backAgain);
  document.addEventListener('close', () => void backAgain(), true);   // a dialog's close does not bubble
  onSettingsPage.profile = () => setTimeout(now, 0);   // the section is shown first
  void look(placeNow()).then(() => tellUpdate());   // the page the app started on
}
