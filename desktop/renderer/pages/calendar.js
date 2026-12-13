// Calendar page: screenings and interviews on a month grid, with the agenda beside it (renderer/calendar.js). From the job
// list (Next interview) and the saved recordings (Notion 🎤 Interviews); clicking a meeting opens its job's page here.
import {date as displayDate} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {offlineWords} from '../interview-library.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import * as cal from '../calendar.js';
import {shared} from './shared.js';
import {$, savedAgo} from './core.js';
import {dismissInterview} from './happened.js';
import {openView} from './nav.js';
import {openPrepEvent, showIvTab} from './interview-tabs.js';
import {glanceMeetings, glancePrep} from './interview-glance.js';
import {openJobPanel} from './job-panel.js';
import {byStore, storeName} from '../store-words.js';
import {gatedOut} from './notion-connect.js';

const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const KINDS = {screening: [t('pagesExtraCommon.screening'), 'teal'], interview: [t('pagesCommon.interview'), 'info']};
let month = null;        // {year, month} shown
let pastShown = 20;      // how many past meetings the Recent list shows (Load more adds 20)
let calJobs = [];        // the jobs the meetings come from (the Calendar's own small read; the full list only while it is the one at hand)
let recordings = [];     // saved interview rows
// What is on screen: 'loading' (nothing to show yet), 'updating' (a saved copy shown while Notion is read), 'ready', 'failed'.
let phase = 'loading', savedAt = '', failure = '';
let visit = 0, moved = false;   // moved: the user picked a month, so a reload never jumps           // a newer visit makes an older read's answer stale
// A meeting you just dismissed stays off the calendar until a read of Notion no longer has it (a read already under way,
// or Notion's own delay, would otherwise bring it back for a few seconds); never longer than a minute.
const gone = new Map();   // meeting id → until (ms)
const visible = list => list.filter(m => !(gone.get(m.id) > Date.now()));
const jobsLoaded = () => Array.isArray(shared.allJobs) && shared.allJobs.length > 0;

const monthName = ({year, month: m}) => displayDate(new Date(Date.UTC(year, m, 1)), {month: 'long', year: 'numeric', timeZone: 'UTC'});
const timeOf = m => (m.timed ? displayDate(new Date(m.at), {hour: '2-digit', minute: '2-digit', timeZone: ZONE}) : '');
const dayLabel = m => displayDate(new Date(`${m.day}T12:00:00Z`), {weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'});
const name = m => m.company || m.title || t('pagesCommon.interview');

// A meeting's job: its page in the app (Jobs → the side panel) on every store, Notion too (owner, 3 Dec 2026: "Every data should be seen
// in the app"; it used to open the Notion page).
function open(m) {
  if (!m.job?.url) return;
  openView('jobs');
  openJobPanel(m.job);
}

// The small ✕ on a meeting that hasn't been held: give up on it (confirmation first). It leaves the calendar at once.
function cross(m) {
  if (m.held || !m.job || !cal.page(m.job)) return null;
  const button = Object.assign(el('button', 'cal-cross', '×'), {type: 'button', title: t('pagesMisc.dismissInterview')});
  button.setAttribute('aria-label', t('pagesDynamicSetup.m73', {"name": name(m)}));
  button.onclick = event => {
    event.stopPropagation();
    const before = m.job.next_interview;
    dismissInterview({page_id: cal.page(m.job), company: m.company}, {
      onConfirmed: () => { gone.set(m.id, Date.now() + 60000); m.job.next_interview = ''; render(); },
      onFail: () => { gone.delete(m.id); m.job.next_interview = before; render(); },
      onDone: () => loadCalendar()});
  };
  return button;
}

// The prep kit of a meeting still ahead (pages/prep.js viewPrep's item), or null: only a meeting with its application has one.
function prepOf(m) {
  if (m.held || !m.job || !cal.page(m.job)) return null;
  return {page_id: cal.page(m.job), company: m.company || m.job.company || '', job: m.job.title || m.title || '', url: m.job.url || '', badge: ''};
}
// Its Prep button (Interviews → Calendar's agenda): opens the kit, built ahead (lib/auto-prep.js) or now.
function prepButton(m) {
  const item = prepOf(m);
  if (!item) return null;
  const button = Object.assign(el('button', 'soft-button with-icon cal-prep'), {type: 'button', title: t('pagesCommon.prepOpenTitle')});
  button.dataset.feature = 'prep';   // feature-signals.js
  button.append(icon('file-text'), el('span', '', t('pagesCommon.prepShort')));
  button.onclick = event => { event.stopPropagation(); openPrepEvent(item); };
  return button;
}

function chip(m) {
  const button = el('button', `cal-chip kind-${m.kind}${m.held ? ' held' : ''}`);
  const when = `${m.held ? '✓ ' : ''}${timeOf(m)}`.trim();
  if (when) button.append(el('span', 'cal-chip-time', when));
  button.append(el('span', 'cal-chip-name', name(m)));
  button.title = `${KINDS[m.kind][0]}${m.round ? ` · ${m.round}` : ''} · ${name(m)}${m.held ? t('pagesMisc.held') : ''}`;
  button.onclick = () => open(m);
  const x = cross(m);
  if (!x) return button;
  const wrap = el('span', 'cal-chip-wrap');
  wrap.append(button, x);
  return wrap;
}

function row(m, ahead = false) {
  const line = el('button', 'cal-row');
  const job = m.title !== name(m) ? m.title : '';
  line.append(el('b', 'cal-who', name(m)), el('span', 'cal-when', `${dayLabel(m)}${timeOf(m) ? ` · ${timeOf(m)}` : ''}`),
    ...(job ? [el('span', 'cal-job', job)] : []), el('span', `cal-stage kind-${m.kind}`, m.round || KINDS[m.kind][0]));
  line.onclick = () => open(m);
  const extras = [ahead && prepButton(m), cross(m)].filter(Boolean);
  if (!extras.length) return line;
  const wrap = el('div', 'cal-row-wrap');
  wrap.append(line, ...extras);
  return wrap;
}

function emptyUpcoming() {
  const box = el('div', 'cal-empty');
  box.append(icon('calendar'), el('b', '', t('pagesLettersData.noUpcoming')), el('span', 'muted small', t('pagesLettersData.emailBookings')));
  return box;
}
const skeletons = () => [0, 1, 2].map(() => { const box = el('div', 'cal-row'); box.append(el('span', 'skeleton w-40'), el('span', 'skeleton w-80')); return box; });

function status() {
  const text = phase === 'loading' ? byStore(t('pagesCommon.readingNotion'), t('pagesCommon.reading'))
    : phase === 'updating' ? byStore(t('pagesExtraCommon.updatingNotion'), t('pagesExtraCommon.updating'))
    : phase === 'failed' ? t('pagesDynamicSetup.m76', {"storeName": storeName(), "value2": savedAt ? t('pagesDynamicSetup.m77', {savedAt}) : '', "failure": failure}).trim() : '';
  const node = $('cal-status');
  node.replaceChildren(...(phase === 'failed' || !text ? [] : [el('span', 'spinner')]), text);
  node.className = `muted small cal-status${phase === 'failed' ? ' bad' : ''}`;
  node.title = text;
  node.hidden = !text;
}

export function render() {
  status();
  const list = visible(cal.meetings(calJobs, recordings, {zone: ZONE}));
  const today = cal.dayKey(new Date(), ZONE);
  // Today greys out while the grid already shows this month: pressed there it rightly did nothing, which read as a broken button (#83).
  const now = new Date();
  $('cal-today').disabled = month.year === now.getFullYear() && month.month === now.getMonth();
  $('cal-title').textContent = monthName(month);
  const weeks = cal.monthGrid(month.year, month.month, list, today);
  const head = [t('pagesAuditFirst.a37'), t('pagesAuditFirst.a38'), t('pagesAuditFirst.a39'), t('pagesAuditFirst.a40'), t('pagesAuditFirst.a41'), t('pagesAuditFirst.a42'), t('pagesAuditFirst.a43')].map(day => el('span', 'cal-dow', day));
  const cells = weeks.flat().map((cell, i) => {
    const node = el('div', `cal-cell${cell.inMonth ? '' : ' out'}${cell.today ? ' today' : ''}${i % 7 > 4 ? ' weekend' : ''}`);
    node.append(el('span', 'cal-num', cell.num), ...cell.meetings.slice(0, 3).map(chip));
    if (cell.meetings.length > 3) node.append(el('span', 'muted small', t('pagesShortActivity.m79', {"value1": cell.meetings.length - 3})));
    return node;
  });
  $('cal-grid').replaceChildren(...head, ...cells);
  const {upcoming, past} = cal.agenda(list, Date.now(), ZONE);
  glanceMeetings(upcoming.slice(0, 3).map(m => `${name(m)}, ${dayLabel(m)}`), upcoming.length, phase === 'loading');   // Overview's Next up
  glancePrep(upcoming.map(prepOf).find(Boolean) || null);   // and the soonest interview's Prep (one with its application)
  if (phase === 'loading') { $('cal-upcoming').replaceChildren(...skeletons()); $('cal-past').replaceChildren(...skeletons()); return; }
  $('cal-upcoming').replaceChildren(...(upcoming.length ? upcoming.map(m => row(m, true)) : [emptyUpcoming()]));
  $('cal-past').replaceChildren(...(past.length ? past.slice(0, pastShown).map(m => row(m)) : [el('p', 'muted small', t('pagesLettersData.noPast'))]));
  $('cal-past-count').textContent = past.length || '';
  $('cal-past-count').hidden = !past.length;
  $('cal-past-foot').hidden = past.length <= 20;
  $('cal-past-shown').textContent = t('pagesShortActivity.m80', {"value1": Math.min(pastShown, past.length), "length": past.length});
  $('cal-past-more').hidden = pastShown >= past.length;
}

// A month with nothing in it, and a meeting coming later: open on that one (until the user picks a month themselves).
function openOnNext() {
  if (moved) return;
  const list = visible(cal.meetings(calJobs, recordings, {zone: ZONE}));
  const inMonth = list.some(m => m.day.startsWith(`${month.year}-${String(month.month + 1).padStart(2, '0')}`));
  const next = cal.agenda(list, Date.now(), ZONE).upcoming[0];
  if (!inMonth && next) month = {year: Number(next.day.slice(0, 4)), month: Number(next.day.slice(5, 7)) - 1};
}

// Cache first: the last jobs and recordings read (kept on this Mac by main.js) paint at once, then Notion is read and the
// page swaps in the fresh copy. A failed read keeps what is shown and says so; it never turns into an empty calendar.
// Two small reads, each painting as it arrives: the Applications rows (the only jobs with a Next interview; the full Jobs
// list took ~10 s because it also reads every job a search found) and the saved recordings (~4 s).
export async function loadCalendar() {
  if (gatedOut('calendar')) return;   // behind the Notion gate: nothing reads it (#410)
  if (!month) { const now = new Date(); month = {year: now.getFullYear(), month: now.getMonth()}; }
  const mine = ++visit;
  const [cachedJobs, cachedRecordings] = await Promise.all([
    window.pilot.cached('calendar').catch(() => null), window.pilot.cached('calendarRecordings').catch(() => null)]);
  if (mine !== visit) return;
  if (cachedJobs?.result?.jobs?.length) calJobs = cachedJobs.result.jobs;
  else if (jobsLoaded()) calJobs = shared.allJobs;
  if (cachedRecordings?.result?.interviews) recordings = cachedRecordings.result.interviews;
  savedAt = cachedRecordings?.at || cachedJobs?.at ? savedAgo(cachedRecordings?.at || cachedJobs?.at) : '';
  phase = calJobs.length || cachedRecordings ? 'updating' : 'loading';
  openOnNext();
  render();
  let jobsOk = false, recordingsOk = false, error = '';
  const finish = () => {
    if (mine !== visit) return;
    if (jobsOk && recordingsOk) {
      phase = 'ready'; failure = ''; savedAt = '';
      const still = new Set(cal.meetings(calJobs, recordings, {zone: ZONE}).map(m => m.id)); for (const id of [...gone.keys()]) if (!still.has(id)) gone.delete(id);
    } else if (jobsOk === null || recordingsOk === null) { phase = 'failed'; failure = error || t('pagesAuditFirst.a44'); }
    else phase = 'updating';
    openOnNext();
    render();
  };
  window.pilot.calendarJobs().then(fresh => {
    if (Array.isArray(fresh?.jobs) && !fresh.error) { calJobs = fresh.jobs; jobsOk = true; } else { jobsOk = null; error ||= String(fresh?.error || ''); }
  }, () => { jobsOk = null; }).then(finish);
  window.pilot.calendarRecordings().then(saved => {
    if (Array.isArray(saved?.interviews)) { recordings = saved.interviews; recordingsOk = true; } else { recordingsOk = null; error ||= saved?.offline ? offlineWords() : String(saved?.error || ''); }   // offline: plain words, never the engine's text
  }, () => { recordingsOk = null; }).then(finish);
}

const step = by => { moved = true; const d = new Date(Date.UTC(month.year, month.month + by, 1)); month = {year: d.getUTCFullYear(), month: d.getUTCMonth()}; render(); };

export async function init() {
  $('cal-more-view').onclick = () => showIvTab('overview');   // the saved interviews: the library on Overview, this same page
  $('cal-past-more').onclick = () => { pastShown += 20; render(); };
  $('cal-prev').onclick = () => step(-1);
  $('cal-next').onclick = () => step(1);
  // Today only moves the grid, as Prev/Next do: it used to re-read the whole calendar from Notion (about 1 s with no sign of work, #67).
  $('cal-today').onclick = () => { const now = new Date(); moved = true; month = {year: now.getFullYear(), month: now.getMonth()}; render(); };
}
