// Interviews page tabs (owner, 3 Dec 2026: Interviews and Calendar are one page): Overview (consent, Next up and the saved interviews' library),
// Recordings (on this Mac, not saved yet), Calendar (the month grid and agenda, pages/calendar.js) and Insights (patterns and Practice next).
// The open tab is kept for a reload (sessionStorage), like the open page (view-memory.js). openView('calendar') opens this page on Calendar.
import {$, show} from './core.js';
import {registerPart, visitPart} from './nav-history.js';
import {featureOpened} from '../feature-signals.js';

export const IV_TABS = ['overview', 'recordings', 'calendar', 'insights'];
const KEY = 'jp.interviews.tab';
let current = 'overview';
try { const saved = sessionStorage.getItem(KEY); if (IV_TABS.includes(saved)) current = saved; } catch { /* private window: starts on Overview */ }

// The page reads everything when it opens (nav.js: the interviews and the calendar, which Overview's Next up also shows), so a tab only shows.
export function showIvTab(name) {
  if (!IV_TABS.includes(name)) return;
  current = name;
  if (name === 'calendar') featureOpened('calendar');
  try { sessionStorage.setItem(KEY, name); } catch { /* not kept: fine */ }
  for (const tab of document.querySelectorAll('.iv-tabs [data-iv-tab]')) {
    const on = tab.dataset.ivTab === name;
    tab.classList.toggle('is-active', on);
    tab.setAttribute('aria-selected', String(on));
  }
  for (const panel of document.querySelectorAll('[data-iv-panel]')) show(panel, panel.dataset.ivPanel === name);
  document.dispatchEvent(new CustomEvent('iv-tab-shown', {detail: name}));   // pages/feature-hints.js
}

// The page a view name opens: "calendar" (a notification, back/forward, a reload from before 3 Dec 2026) is Interviews on its Calendar tab.
export function pageOf(name) {
  if (name !== 'calendar') return name;
  showIvTab('calendar');
  return 'interviews';
}

// The Recordings tab's count: the recordings on this Mac not saved yet (none: no pill).
export function countUnsaved(count) {
  const pill = $('iv-tab-unsaved');
  if (!pill) return;
  pill.textContent = String(count);
  show(pill, count > 0);
}

// Wires the tab buttons and shows the tab kept from before a reload (Overview the first time). Called once by interviews.js init.
export function initTabs() {
  for (const tab of document.querySelectorAll('.iv-tabs [data-iv-tab]')) tab.addEventListener('click', () => { visitPart('interviews', tab.dataset.ivTab, current); showIvTab(tab.dataset.ivTab); });
  showIvTab(current);
  registerPart('interviews', showIvTab);
}

/** The event that opens a job's interview prep dialog (pages/prep.js listens): detail is viewPrep's item {page_id, company, job, url}. */
export const PREP_EVENT = 'jp-open-prep';
/** Opens the prep dialog on `item` (Interviews → Prep) without importing pages/prep.js. */
export const openPrepEvent = item => window.dispatchEvent(new CustomEvent(PREP_EVENT, {detail: item}));
