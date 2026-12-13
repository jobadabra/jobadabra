// The mini-tours: two or three stops, once, the first time a place opens (owner, 13 Dec 2026; docs/superpowers/plans/2026-12-13-feature-discovery.md): a job's panel, Applying with its first application, Interviews, the Profile.
// Whether one goes now: lib/feature-hints.js (never on the first day of use, and it takes the day). The card that walks the stops: pages/menu.js showTour. Here: the stops and their words.
// Guard: test/unit/renderer/whats-new.test.js, integration/app/screen-feature-hints.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';

const stop = (key, target, how = 'under') => ({id: key, target, [how]: true, title: t(`pagesDiscoveryTours.${key}Title`), text: t(`pagesDiscoveryTours.${key}Text`)});
export const MINI = {
  job: [stop('jobMatch', '#job-panel [data-job-tab="match"]'), stop('jobApplication', '#job-panel [data-job-tab="application"]'), stop('jobDocuments', '#job-panel [data-job-tab="documents"]')],
  sessions: [stop('sessionsList', '#ss-list > :first-child'), stop('sessionsNext', '#ss-decision', 'beside'), stop('sessionsForm', '#ss-form-card', 'beside')],
  interviews: [stop('interviewsRecord', '#iv-record', 'beside'), stop('interviewsPrep', '#iv-glance-prep', 'beside'), stop('interviewsCalendar', '[data-iv-tab="calendar"]')],
  profile: [stop('profileCv', '[data-profile-tab="cv"]'), stop('profileDetails', '[data-profile-tab="details"]'), stop('profileAnswers', '[data-profile-tab="answers"]')],
};
const onScreen = selector => { const node = document.querySelector(selector); return !!node && !node.closest('[hidden]') && node.offsetParent !== null; };
/** The place's stops that are on screen now; [] when fewer than two are (an empty page: nothing to walk through yet). */
export function stopsNow(place, present = onScreen) {
  const stops = (Object.hasOwn(MINI, place) ? MINI[place] : []).filter(each => present(each.target));
  return stops.length < 2 ? [] : stops;
}
