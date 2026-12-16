import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
// The first-launch menu tour: which stops, in which order, and whether it was seen.
// Why (owner, 13 Dec 2026: "Shorten to 8"; 9 since 15 Dec 2026, the Find jobs menu): what it no longer names is told by a mini-tour or a hint when the person gets there (pages/mini-tours.js, pages/feature-hints.js).
// Never shown again once done or skipped. Guarded by test/unit/renderer/menu-reveal.test.js.
export const STOPS = [
  {id: 'focus', target: '.nav[data-view="focus"]', title: t('helperGuide.focusTitle'), text: t('helperGuide.tourFocus')},
  {id: 'jobs', target: '.nav[data-view="jobs"]', title: t('helperGuide.jobsTitle'), text: t('helperGuide.tourJobs')},
  // Why (owner, 15 Dec 2026, "Yes, in sc's PR"): the ⋯ beside Find jobs holds the other ways to find jobs, adding a job board too; drawn open, as the job's menu below.
  {id: 'find-more', view: 'jobs', sample: 'find', target: '#tour-find-menu', also: '#find-more', before: true, title: t('helperGuide.tourFindMenuTitle'), text: t('helperGuide.tourFindMenu')},
  // Why (owner, 13 Dec 2026: "Let's make sure to include the 3 dots options menu of each job in the tour"): a sample row with its menu drawn open; no real job's menu opens.
  {id: 'more-on-job', view: 'jobs', sample: 'row', target: '#tour-job-row .ui-menu', also: '#tour-job-row .ui-more', before: true, title: t('helperGuide.tourJobMenuTitle'), text: t('helperGuide.tourJobMenu')},
  // Why (owner, 12 Dec 2026: "add to the initial tour of the app, the job drawer", then "we can add a sample/demo/empty/blank job just to demonstrate"): a tester did not find Tailor CV, the cover letter or the kept documents. A first launch has no job, so
  // everyone sees the same sample job (pages/tour-sample.js), as a `row` in the stop above and as the `panel` here: a drawing only, never a job of the list.
  {id: 'job', view: 'jobs', sample: 'panel', target: '#job-panel', inside: true, title: t('helperGuide.tourJobTitle'), text: t('helperGuide.tourJob')},
  {id: 'applying', target: '.nav[data-view="sessions"]', title: t('helpers.stageApplying'), text: t('helperGuide.tourApplying')},
  // Why (owner, 12 Dec 2026: "enable email/telegram notifications", "it should change the screen to the right section"): it opens its place in Settings and lights the control, and is left out once set up.
  {id: 'notify', view: 'settings', target: '#setting-notify', beside: true, section: 'notifications', title: t('helperGuide.tourNotifyTitle'), text: t('helperGuide.tourNotify'), skip: now => now.notify},
  {id: 'palette', target: '#palette-hint', title: t('helperGuide.searchCommands'), text: t('helperGuide.tourPalette')},   // owner, 5 Nov 2026: "and the search and commands"
  // Why (fb 6/7, 5 Nov 2026, spec report-instead-of-leaving): the one-click feedback path, with the reply-within-a-day promise; the last word of the tour.
  {id: 'feedback', target: '#nav-feedback', title: t('helperGuide.sendFeedback'), text: t('helperGuide.tourFeedback')},
];
/** What is set up already, from the app's state: {notify}. */
export const setUp = ({state} = {}) => ({notify: !!state?.notifyBy?.some(way => way === 'email' || way === 'telegram')});
/** Where the card goes: {top, left} in px for a stop whose box is `rect` ({top, right, height}), the sidebar's right edge `sidebarRight`, the card's size and the window's. Beside the menu and level with the stop (the menu's own buttons),
 *  or right `under` it and level with its left edge (a mini-tour's tab or button) or in the lower right corner `inside` it (the job panel), or left of it and level with its top (`before`: an open menu), or right of it and level with its top (`after`: a list row, so the rows under it stay readable), or `beside` it: right under a Settings card, above it when there is no room, so its buttons stay free; never above 8px, never past the bottom or right edge. Why (code review of fb 6/7, 5 Nov 2026): the Send feedback stop at the foot of the sidebar ran past the window's bottom. */
export function cardSpot({rect, sidebarRight, cardWidth, cardHeight, viewport, under = false, inside = false, beside = false, before = false, after = false}) {
  if (after) return {top: Math.max(8, Math.min(Math.round(rect.top), viewport.height - cardHeight - 8)), left: Math.max(8, Math.min(Math.round(rect.right + 12), viewport.width - cardWidth - 8))};
  if (before) return {top: Math.max(8, Math.min(Math.round(rect.top), viewport.height - cardHeight - 8)), left: Math.max(8, Math.round(rect.left - cardWidth - 12))};
  const room = Math.max(8, viewport.height - cardHeight - 8), left = Math.max(8, Math.min(Math.round(inside || beside ? rect.right - cardWidth - 24 : under ? rect.left : sidebarRight + 12), viewport.width - cardWidth - 8));
  const below = Math.round(rect.bottom + 12);
  const top = beside || under ? (below <= room ? below : Math.round(rect.top - cardHeight - 12)) : inside ? Math.round(rect.bottom - cardHeight - 24) : Math.round(rect.top + rect.height / 2 - 40);
  return {top: Math.max(8, Math.min(top, room)), left};
}
export const STEP_MS = 3000, ACT_MS = 8000;   // a stop with something to press or more to read (a job, a setting) stays longer
// Only the stops whose target is on screen now.
export const stopsFor = (present, now = {}) => STOPS.filter(stop => !stop.skip?.(now) && (stop.view || present(stop.target)));   // a stop on another page is looked for when its page is open
/** The index of the first stop at or after `from` whose target is on screen now, or stops.length. Why (code review of fb 6b/7, 5 Nov 2026): stops are chosen once at the start; a person who opens the Sessions page mid-tour hides the tray, and the card then pointed at nothing. */
export function nextPresent(stops, from, present) {
  let at = from;
  while (at < stops.length && !stops[at].view && !present(stops[at].target)) at += 1;
  return at;
}
const KEY = 'jp.menu.tour';
export const seen = storage => { try { return storage.getItem(KEY) === 'done'; } catch { return true; } };   // storage blocked: do not nag
// A screenshot run (lib/e2e-hidden.js captureQuery: `?capture=1`) never shows the tour: it covered the sidebar in PR shots (owner, 17 Oct 2026).
export const captureRun = search => new URLSearchParams(search || '').has('capture');
/**
 * What an input on the page does to a running tour: '' = nothing (it is on the tour's card, or only moves the focus), 'home' = Esc ends it, 'stay' = the person started working: it ends
 * and leaves them where they are. Why (12 Dec 2026, PR #4608's red "Stop on the card" steps): the tour opens pages and a sample job, and went on over an application the person was running.
 */
export function leaves({type, key = '', inCard = false}) {
  if (type === 'keydown' && key === 'Escape') return 'home';
  return inCard || ['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(key) ? '' : 'stay';
}
export const markSeen = storage => { try { storage.setItem(KEY, 'done'); } catch { /* ignore */ } };
