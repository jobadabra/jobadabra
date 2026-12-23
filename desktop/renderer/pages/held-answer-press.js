// Continue filling on a held form, in the drawer: the person's answers go into the page it holds (lib/held-answer.js) and are kept by the app's own judgment (22 Dec 2026: no question; before, a pop-up asked: owner, 13 Dec 2026). Why (owner, 18 Dec 2026, via coordinator 27; the 0.9.71 retest, A01: Continue filling "saves
// the answer for reuse and runs the same refill as Fill it again"; it should "write that one field on the current page, keep a one-off answer to this application, and ask separately
// before saving it for reuse"). A page that is gone answers 'gone': the caller keeps the old way (each answer saved, the form filled again from its kept copy).
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {sessionPlace} from '../targets.js';
import {pressed} from './press-watch.js';

/**
 * After the answers went into the page, with no question to the person (owner, 22 Dec 2026: "The saving decision should happen automatically"): main keeps each one (lib/answer-keeping.js), saved for the next
 * applications when the app's own verdict says reusable, else with this application. One toast informs about what was saved for next time and names it; a failure is one toast too. `given`: [{question, value}].
 */
export async function keepAnswers(given, on, item, {inPage = false} = {}) {
  const saved = [];
  for (const one of given) {
    const kept = await Promise.resolve(window.pilot.keepAnswer(one.question, one.value, item.id)).catch(error => ({ok: false, error: String(error?.message || error)}));
    // A one-job answer of a closed form that no kept copy could hold would be lost at the refill (Claude review on #5147): said, and the drawer keeps what was typed. In the live page it is already there.
    if (!kept?.ok || kept.error || (!inPage && !kept.saved && kept.here === false)) { on.toast?.(t('pagesReadyTab.answerNotSaved'), kept?.error || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad'); return false; }
    if (kept.saved) saved.push(one.question);
  }
  if (saved.length) on.toast?.(t('pagesReadyTab.answerSaved'), saved.join(' · '), sessionPlace(item), 'good');
  return true;
}

// Why (21 Dec 2026): a drawer row also carries its control (`input`), which Electron's bridge cannot send, so a closed form's Fill it again failed before main could say the page was gone. Only an answer's own fields cross: a value, a tick with its text, the picks with the field's key, or the one option of an agreement (A163).
const sent = ({question, value, key, picks, tick, text, choose, options}) => ({label: question, ...(typeof tick === 'boolean' ? {key, tick, text} : picks ? {key, picks} : choose ? {key, choose, options} : {value})});

// The question by name and the one step that works for it. Why (A178, 0.9.94): the old words said "press Continue" under a "Continue filling" title, on a drawer with no such button.
function notTaken(result, missed, given) {
  const long = result?.tooLong, every = given.map(one => one.question);
  const tooLong = long ? given.filter(one => (one.value || '').length > 4000).map(one => one.question) : [];
  const names = long ? (tooLong.length ? tooLong : every) : missed.length ? missed : every;   // never an empty name, whatever the limit is
  return afterName(long ? 'pagesReadyTab.answerTooLong' : 'pagesReadyTab.answerNotInPage', names.join(' · '));
}
// A question that ends its own sentence ("…here?", a required "*" after it too) takes no colon: the words after it start a sentence.
function afterName(key, question) {
  const words = t(key, {question});
  if (!/[?.!:…？]\s*\*?\s*$/.test(question)) return words;
  const rest = words.slice(question.length).replace(/^\s*:\s*/, '');
  return `${question} ${rest.charAt(0).toLocaleUpperCase()}${rest.slice(1)}`;
}

/**
 * `item`: the held session; `given`: [{question, value}] typed in the drawer, {question, key, picks} for the options picked of a several-choice question, or {question, tick, key, text} for an agreement ticked there; `on`: the drawer's callbacks (toast): the keep question (a test answers it);
 * `more`: something else is still asked; `earlier`: what was written before this one, for the one keeping. -> 'done' (written, the run goes on), 'gone' (the page is not held:
 * fill it again), 'words' (the list took its catch-all and nobody could say which box takes the words: the live preview), 'refused' (the page took none of the answers: said in a toast, the form stays as it was), or 'failed' (the call itself failed, e.g. a browser that did not answer: same toast; a pick stays chosen to be sent again).
 */
export async function answerInPage(item, given, on, {more = false, earlier = []} = {}) {
  pressed('answer');
  const result = await Promise.resolve(window.pilot.sessionAnswerHeld(item.id, given.map(sent), more)).catch(error => ({ok: false, error: String(error?.message || error)}));
  if (result?.gone) return 'gone';
  for (const one of given) one.landed = result?.written?.find(each => each?.label === one.question && each.chose) || null;   // the list's own option that went in, when it is not the answer's words (A243)
  const wordsOut = !result?.ok && given.length > 0 && given.every(one => one.landed?.details?.ok === false);   // the list took its catch-all; the person's words are still to go in, and the run waits
  if (wordsOut && given.some(one => !one.landed.details.label)) return 'words';
  if (!result?.ok && !wordsOut) {
    const missed = (result?.written || []).filter(each => !each?.ok).map(each => each.label).filter(Boolean);   // the fields that did not take their answer: named, their typed values kept in the drawer
    on.toast?.(t('pagesReadyTab.answerNotTaken'), result?.error || notTaken(result, missed, given), sessionPlace(item), 'warn');
    return missed.some(label => given.some(one => one.question === label)) ? 'refused' : 'failed';   // the page's own no to this field, or anything else (A112)
  }
  for (const one of given) if (result.formOnly?.includes(one.question)) one.formOnly = true;   // remembered on the answer: the keep question may come only after a later one
  if (more) return 'done';   // questions are left: the run waits, and the keeping comes once, after the last
  const keep = [...earlier, ...given].filter(one => one.value !== undefined && !one.formOnly);   // an agreement's tick, this form's own options, or a permit question that names no place (A86) are never kept for another application
  if (keep.length) await keepAnswers(keep, on, item, {inPage: true});   // after the answers went in: the run already goes on in the page
  return 'done';
}
