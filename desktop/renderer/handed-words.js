// What the row of a handed-back application says in Applying → Ready to send: that its form is filled only when it was, else why nothing is filled. Pure: no window, no I/O.
// Guard: test/unit/renderer/handed-words.test.js.
import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';

// Our own hand-over reasons that come before any field is filled (lib/background-apply-controller.js deadEnd, extension/background-session.mjs observe).
const UNFILLED = {no_form: 'pagesExtraLabels.noForm', posting_gone: 'pagesExtraLabels.jobClosed', run_unreadable: 'pagesNextStep.lineStartAgain', captcha_preflight: 'helperTail.triageCaptcha', sign_in_required: 'pagesReadinessTab.needSignIn', linkedin_signed_out: 'pagesReadinessTab.needSignIn',   // words-ok: our own hand-off reason ids
  browser_session_unavailable: 'helperTail.triageNoLoad', kit_unread: 'helperTail.kitUnread'};
// The ones that come only after the form was filled and judged, or that our server gives for a form it filled in part.
const FILLED = new Set(['incomplete_or_uncertain', 'captcha_runtime', 'server_needs_you']);   // words-ok: our own hand-off reason ids
// Why (21 Dec 2026: also a run that never left the queue, no page was opened; 24 Dec 2026, A325: also one the person said was not sent, whose page closed with their answer; owner, 18 Dec 2026: "Too many times the tab/session is getting lost"; 27's report: eight rows said "its filled form waits for you" after a restart had closed every form): the hidden browser
// dies with the app, so a run handed over for a quit or an update has no page left. Its row says so and offers Fill it again, never a filled form that waits.
const GONE = new Set(['app_closed', 'app_updated', 'not_started', 'not_sent']);   // words-ok: our own hand-off reason ids
/** Whether no page of this application is open for sure: its run was handed over because the app (and its hidden browser) closed, or it never left the queue. Pure. */
export const formGone = background => GONE.has(background?.reason || '');
/** `background`: the session's state ({reason, readyAt: when its form was judged filled}). -> the words, '' when nothing is known to be filled and the reason has no words of its own. */
export function handedWords(background = {}) {
  const {reason = '', readyAt = 0} = background || {};
  if (formGone(background)) return t('pagesReadyTab.formClosed');
  return Object.hasOwn(UNFILLED, reason) ? t(UNFILLED[reason]) : readyAt || FILLED.has(reason) ? t('pagesReadyTab.formWaits') : '';
}
