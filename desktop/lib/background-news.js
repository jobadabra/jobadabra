// The extension's news about one Background job other than `ready`, and whether the person's cursor still sits in a field they typed in (A176).
import {loggedHandBack} from './browser-unanswered.js';
import {codeAsked, forgetCode} from './code-step.js';
import {checkStep, heldAfterNone, lateCheck} from './check-resume.js';
import {reliability} from './reliability-records.js';

/**
 * @param {{store: object, checks: object, log: Function, stopAsked: Function, cache: Function, latest: Map, markManualFor: Function, now: () => number, keeper: object}} parts the controller's own
 * @returns {{card: (id: string, state: string) => object, note: (item: object, typingNow: unknown) => boolean, other: (payload: object, item: object, owner: string) => Promise<object>}}
 */
export function createExtensionNews({store, checks, log, stopAsked, cache, latest, markManualFor, now, keeper}) {
  const typing = new Set();   // sessions held because the person's cursor is in a field they typed in
  /** Whether it is, kept for the drawer's card. -> the same. */
  const note = (item, typingNow) => { if (typingNow === true) typing.add(item.id); else typing.delete(item.id); return typingNow === true; };
  async function other(payload, item, owner) {
    if (payload.action === 'check-passed' || payload.action === 'check-still') return checkStep(payload, {item, store, owner, checks, stopped: stopAsked(item), cache, waitingAnswers: keeper.waitingAnswers});
    if (payload.action === 'check-answered') { keeper.answersPlaced?.(item.id, payload.placed); return {ok: true}; }   // the kept answers it wrote after the check (after-check-answers.js)
    if (payload.action === 'manual') {   loggedHandBack(log, item.id, payload);   // the launch's own words, when a tab could not open
      lateCheck(log, item.id, payload, latest.get(item.id), now());
      heldAfterNone(log, item.id, payload);
      // `widget`: a check that could be solved was on the page (extension/check-passed.js). None where the filled form's judge asked for one = a false check; none on a page's first look cannot be told.
      if (/^captcha_/.test(payload.reason || '') && typeof payload.widget === 'boolean') reliability.mark(item.id, payload.widget ? 'realCheck' : payload.post === 'judge' ? 'falseCheck' : 'unknownCheck');   // words-ok: our own hand-off reason ids, not page knowledge
      const state = await markManualFor(item, payload);
      return {ok: state.ok !== false, manual: true, reason: state.reason, reveal: state.reason !== 'captcha_preflight'};   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
    }
    if (payload.action !== 'typing') return {ok: false};
    note(item, true); cache(item, latest.get(item.id)); return {ok: true};
  }
  // Only a job still waiting to send is held: one handed over or ended since keeps no flag.
  const FILLS = new Set(['queued', 'preflight', 'filling']);   // words-ok: our own states: a new fill, so what an earlier page asked is over
  const codeOf = (id, state) => { if (FILLS.has(state)) forgetCode(id); return codeAsked(id) ? {codeAsked: true} : {}; };
  return {card: (id, state) => (state === 'waiting_to_submit' && typing.has(id) ? {typing: true} : codeOf(id, state)), note, other};
}
