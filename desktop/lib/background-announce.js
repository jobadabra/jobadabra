// The one notice of a background form handed to the person (moved out of background-apply-controller.js, 23 Dec 2026).
import {activityHandoff, activityText} from '../i18n/activity-notices.js';
import {t as serverText} from '../i18n/server-notices.js';
import {HANDOFF, NOTICES, OWN_STEPS} from './background-apply-words.js';
import {goesOnByItself} from './check-resume.js';
import {codeWaits} from '../renderer/code-asked.js';
import {employerOf, namedNotice} from './fill-notice.js';

/**
 * Says a hand-over once, with the step it needs; a step the person took themselves is not said.
 * @returns {{announce: Function, announceNew: Function}} announce -> false for their own step; announceNew: a hand-over the store made while judging a page (A220: it was silent)
 */
export function createAnnounce(notify) {
  function announce(item, reason, state) {
    if (OWN_STEPS.has(reason)) return false;
    const target = {view: 'sessions', session: item.id};
    if (codeWaits({...state, codeAsked: item.background?.codeAsked})) notify(serverText('serverNotice.codeTitle', {employer: employerOf(item)}), '', target, 'warn', {step: serverText('serverNotice.stepCode')});
    else if (/^captcha_/.test(reason)) notify(serverText('serverNotice.siteCheckTitle', {employer: employerOf(item)}), '', target, 'warn', {step: serverText('serverNotice.stepSolve')});   // words-ok: our own hand-off reason id
    else notify(activityText('needsYou'), namedNotice(item, reason === 'ai_stopped' ? NOTICES.ai_stopped : activityHandoff(reason, undefined, {goesOn: goesOnByItself(state), afterSend: !!state.attempt})), target, 'warn');   // a signed-out AI: never "review and submit", no form may have been reached
    return true;
  }
  // A form with answers left keeps the words its fill notice had (owner, 0.9.93: short): the employer, its state, one link.
  function announceNew(item, state, known) {
    if (known || !HANDOFF.has(state.state)) return;
    if (state.reason !== 'incomplete_or_uncertain') announce(item, state.reason, state);
    else notify(serverText('serverNotice.fillLeftTitle', {employer: employerOf(item)}), '', {view: 'sessions', session: item.id}, 'warn', {step: serverText('serverNotice.stepAnswer')});
  }
  return {announce, announceNew};
}
