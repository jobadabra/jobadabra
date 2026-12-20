// The mini-tours: two or three stops, once, the first time a place opens (owner, 13 Dec 2026; docs/superpowers/plans/2026-12-13-feature-discovery.md): a job's panel, Applying with its first application, Interviews, the Profile.
// Whether one goes now: lib/feature-hints.js (never on the first day of use, and it takes the day). The card that walks the stops: pages/menu.js showTour. Here: the stops and their words.
// Guard: test/unit/renderer/whats-new.test.js, integration/app/screen-feature-hints.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';

const stop = (key, target, how = 'under', also = '') => ({id: key, target, [how]: true, ...(also ? {also} : {}), title: t(`pagesDiscoveryTours.${key}Title`), text: t(`pagesDiscoveryTours.${key}Text`)});
export const MINI = {
  job: [stop('jobMatch', '#job-panel [data-job-tab="match"]'), stop('jobApplication', '#job-panel [data-job-tab="application"]'), stop('jobDocuments', '#job-panel [data-job-tab="documents"]')],
  // Why-changed: sessions stops — Applying became sections with the session in a drawer (ar, 17 Dec 2026, mockup "Applying screen states"): the tour shows the sections a new person sees, never the closed drawer.
  // Why-changed: sessionsList — Applying became a pipeline (owner, 17 Dec 2026): the first row of the stage shown (Filling or Needs you), still none before the first application.
  sessions: [{...stop('sessionsList', '.ap-sections:not([hidden]) > section:not([hidden]) .ss-row', 'under'), needed: true}, stop('sessionsUnsure', '#ap-needs-sections .ss-row[data-step=ConfirmSent]'), stop('sessionsNew', '#ss-new')],
  interviews: [stop('interviewsRecord', '#iv-record', 'beside'), stop('interviewsPrep', '#iv-glance-prep', 'beside'), stop('interviewsCalendar', '[data-iv-tab="calendar"]')],
  profile: [stop('profileCv', '[data-profile-tab="cv"]'), stop('profileDetails', '[data-profile-tab="details"]'), stop('profileAnswers', '[data-profile-tab="answers"]')],
};
const onScreen = selector => { const node = document.querySelector(selector); return !!node && !node.closest('[hidden]') && node.offsetParent !== null; };
/** The place's stops that are on screen now; [] when fewer than two are (an empty page: nothing to walk through yet), or a `needed` stop is not (Applying: no tour before its first application). */
export function stopsNow(place, present = onScreen) {
  const all = Object.hasOwn(MINI, place) ? MINI[place] : [], stops = all.filter(each => present(each.target));
  return stops.length < 2 || all.some(each => each.needed && !stops.includes(each)) ? [] : stops;
}
