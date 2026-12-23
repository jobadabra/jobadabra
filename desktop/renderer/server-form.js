// An application our servers have, filled or stopped at (lib/cloud-runs.js): how the window tells it, why it stopped in the app's own words, and its steps. No window, no I/O. Guard: test/unit/renderer/session-live.test.js, session-steps.test.js.
// `background.server` = {sentAt, endedAt, until (when the server deletes the form), why: 'check' | 'signin' | 'answer' | '', left, saved (its answers are kept on this computer), empty (the server filled nothing)}, written once when the result is collected; times are the server's own, but for sentAt.
import '../i18n/activity-notices.js';
import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';

const SERVED = new Set(['filled_on_server', 'server_needs_you']);   // words-ok: our own hand-off reason ids
/** True when a session's `background` is a form our servers filled or stopped at; false for any other state, or none. */
export const servedForm = background => SERVED.has(background?.reason);
/** The title and tone of a form our servers gave back, for its card and its one notice alike. `saved`: its answers are kept on this computer. */
export function servedTitle({reason, server = {}}, saved) {
  if (reason === 'filled_on_server') return {title: t(saved ? 'pagesCloudConsent.savedFilledTitle' : 'pagesCloudConsent.filledTitle'), tone: 'good'};   // words-ok: our own hand-off reason id
  return {title: t(!saved && server.empty === true ? 'pagesCloudConsent.emptyTitle' : 'pagesCloudConsent.needsTitle'), tone: 'warn'};
}
/** Why the server stopped, as the app says it for its own stops; '' when the server gave no reason the app knows. */
export function serverReason({server = {}} = {}) {
  if (server.why === 'check') return t('activityNotice.captchaPreflight');
  if (server.why === 'signin') return `${t('pagesReadinessTab.needSignIn')}.`;
  return server.why === 'answer' && server.left > 0 ? `${t('helperFlow.requiredLeft', {count: server.left})}.` : '';
}
/** Its steps, [] for an application that never went there. `time` writes a time. */
export function serverSteps(item, time) {
  const background = item.background || {}, {server} = background, when = at => (at ? ` · ${time(at)}` : '');
  if (background.state !== 'cloud' && !server && !servedForm(background)) return [];
  const steps = [{tone: 'done', text: t('pagesCloudConsent.stepSent', {when: when(server?.sentAt || item.startedAt)})}];
  if (servedForm(background)) steps.push(background.reason === 'filled_on_server' ? {tone: 'done', text: t('pagesCloudConsent.stepFilled', {when: when(server?.endedAt)})} : {tone: 'warn', text: t('pagesCloudConsent.stepStopped', {when: when(server?.endedAt)})});
  return steps;
}
