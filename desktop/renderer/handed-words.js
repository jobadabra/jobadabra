// What the row of a handed-back application says in Applying → Ready to send: that its form is filled only when it was, else why nothing is filled. Pure: no window, no I/O.
// Guard: test/unit/renderer/handed-words.test.js.
import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';

// Our own hand-over reasons that come before any field is filled (lib/background-apply-controller.js deadEnd, extension/background-session.mjs observe).
const UNFILLED = {no_form: 'pagesExtraLabels.noForm', posting_gone: 'pagesExtraLabels.jobClosed', captcha_preflight: 'helperTail.triageCaptcha', sign_in_required: 'pagesReadinessTab.needSignIn',   // words-ok: our own hand-off reason ids
  browser_session_unavailable: 'helperTail.triageNoLoad'};
// The ones that come only after the form was filled and judged, or that our server gives for a form it filled in part.
const FILLED = new Set(['incomplete_or_uncertain', 'captcha_runtime', 'server_needs_you']);   // words-ok: our own hand-off reason ids
/** `background`: the session's state ({reason, readyAt: when its form was judged filled}). -> the words, '' when nothing is known to be filled and the reason has no words of its own. */
export function handedWords(background = {}) {
  const {reason = '', readyAt = 0} = background || {};
  return Object.hasOwn(UNFILLED, reason) ? t(UNFILLED[reason]) : readyAt || FILLED.has(reason) ? t('pagesReadyTab.formWaits') : '';
}
