import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
// The first-launch menu tour: which stops, in which order, and whether it was seen. Never shown again once done or skipped. Guarded by test/unit/renderer/menu-reveal.test.js.
export const STOPS = [
  {id: 'focus', target: '.nav[data-view="focus"]', title: t('helperGuide.focusTitle'), text: t('helperGuide.tourFocus')},
  {id: 'jobs', target: '.nav[data-view="jobs"]', title: t('helperGuide.jobsTitle'), text: t('helperGuide.tourJobs')},
  // Why (owner, 13 Dec 2026: "Let's make sure to include the 3 dots options menu of each job in the tour"): a sample row with its menu drawn open; no real job's menu opens.
  {id: 'more-on-job', view: 'jobs', sample: 'row', target: '#tour-job-row .ui-menu', also: '#tour-job-row .ui-more', before: true, title: t('helperGuide.tourJobMenuTitle'), text: t('helperGuide.tourJobMenu')},
  // Why (owner, 12 Dec 2026: "add to the initial tour of the app, the job drawer", then "we can add a sample/demo/empty/blank job just to demonstrate"): a tester did not find Tailor CV, the cover letter or the kept documents. A first launch has no job, so
  // everyone sees the same sample job (pages/tour-sample.js), as a `row` in the stop above and as the `panel` here: a drawing only, never a job of the list.
  {id: 'job', view: 'jobs', sample: 'panel', target: '#job-panel', inside: true, title: t('helperGuide.tourJobTitle'), text: t('helperGuide.tourJob')},
  {id: 'applying', target: '.nav[data-view="sessions"]', title: t('helpers.stageApplying'), text: t('helperGuide.tourApplying')},
  {id: 'actions', target: '.nav[data-view="actions"]', title: t('helpers.actions'), text: t('helperGuide.tourActions')},
  // Why (owner, 12 Dec 2026: "how to connect to gmail or enable email/telegram notifications", "and always on, maybe", then "it should change the screen to the right section"): each opens its place in Settings and lights the control itself, and is left out once done.
  {id: 'gmail', view: 'settings', target: '[data-service="gmail"]', beside: true, section: 'connections', title: t('helperGuide.tourGmailTitle'), text: t('helperGuide.tourGmail'), skip: now => now.gmail},
  {id: 'notify', view: 'settings', target: '#setting-notify', beside: true, section: 'notifications', title: t('helperGuide.tourNotifyTitle'), text: t('helperGuide.tourNotify'), skip: now => now.notify},
  {id: 'always', view: 'settings', target: '#setting-always-on', beside: true, section: 'automation', title: t('helperGuide.tourAlwaysTitle'), text: t('helperGuide.tourAlways'), skip: now => now.always},
  {id: 'more', target: '#nav-more-head', title: t('helperGuide.moreTitle'), text: t('helperGuide.tourMore')},
  // Why (fb 6/7, 5 Nov 2026, spec report-instead-of-leaving): the translated tour still explains the one-click feedback path first when a problem happens, preserving the 1/7 receipt and reply-within-a-day promise.
  {id: 'feedback', target: '#nav-feedback', title: t('helperGuide.sendFeedback'), text: t('helperGuide.tourFeedback')},
  // Why (owner, 5 Nov 2026: "we should include also the theme icon (dark/light) in the virtual tour" and "the panel sidebar collapse/expand"; 12 Dec 2026: one stop for both, to keep the tour at 14): the stop after Send feedback lights both buttons.
  {id: 'look', target: '#theme-toggle', also: '#rail-toggle', title: t('helperGuide.tourLookTitle'), text: t('helperGuide.tourLook')},
  {id: 'palette', target: '#palette-hint', title: t('helperGuide.searchCommands'), text: t('helperGuide.tourPalette')},   // owner, 5 Nov 2026: "and the search and commands"
  // Why (owner, 5 Nov 2026: "we should present these 2 bars ... so that the user knows about them"): the localized tour keeps both footer bars; `above` still places their cards over the bars along the window’s foot.
  {id: 'sessions', target: '#sessions-dock', above: true, title: t('helperGuide.applicationSessions'), text: t('helperGuide.tourSessions')},
  {id: 'activity', target: '#activity', above: true, title: t('helperGuide.lastNextRefresh'), text: t('helperGuide.tourRefresh')},
];
/** What is set up already, from the app's state: {gmail, notify, always}. `checks`: the last service checks (pages/settings.js), null when none ran yet. */
export const setUp = ({state, hosted, checks} = {}) => ({
  gmail: !!(checks?.gmail?.connected || checks?.google?.connected),
  notify: !!state?.notifyBy?.some(way => way === 'email' || way === 'telegram'),
  always: !!(hosted?.on || state?.settings?.cloud?.repo),
});
/** Where the card goes: {top, left} in px for a stop whose box is `rect` ({top, right, height}), the sidebar's right edge `sidebarRight`, the card's size and the window's. Beside the menu and level with the stop (the menu's own buttons),
 *  or `above` the stop (the bars at the foot) or in the lower right corner `inside` it (the job panel), or left of it and level with its top (`before`: an open menu), or `beside` it: right under a Settings card, above it when there is no room, so its buttons stay free; never above 8px, never past the bottom or right edge. Why (code review of fb 6/7, 5 Nov 2026): the Send feedback stop at the foot of the sidebar ran past the window's bottom. */
export function cardSpot({rect, sidebarRight, cardWidth, cardHeight, viewport, above = false, inside = false, beside = false, before = false}) {
  if (before) return {top: Math.max(8, Math.min(Math.round(rect.top), viewport.height - cardHeight - 8)), left: Math.max(8, Math.round(rect.left - cardWidth - 12))};
  const room = Math.max(8, viewport.height - cardHeight - 8), left = Math.max(8, Math.min(Math.round(inside || beside ? rect.right - cardWidth - 24 : sidebarRight + 12), viewport.width - cardWidth - 8));
  const under = Math.round(rect.bottom + 12);
  const top = beside ? (under <= room ? under : Math.round(rect.top - cardHeight - 12)) : inside ? Math.round(rect.bottom - cardHeight - 24) : above ? Math.round(rect.top - cardHeight - 12) : Math.round(rect.top + rect.height / 2 - 40);
  return {top: Math.max(8, Math.min(top, room)), left};
}
export const STEP_MS = 3000, ACT_MS = 8000;   // a stop with something to press or more to read (a job, a setting) stays longer
// Only the stops whose target is on screen now (More is gone once everything is unlocked; the icon rail has no More).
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
