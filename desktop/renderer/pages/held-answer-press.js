// Continue filling on a held form, in the drawer: the person's answers go into the page it holds (lib/held-answer.js), kept for this application only; saving them for later applications
// is a separate question asked after (a pop-up asks, a toast informs: owner, 13 Dec 2026). Why (owner, 18 Dec 2026, via coordinator 27; the 0.9.71 retest, A01: Continue filling "saves
// the answer for reuse and runs the same refill as Fill it again"; it should "write that one field on the current page, keep a one-off answer to this application, and ask separately
// before saving it for reuse"). A page that is gone answers 'gone': the caller keeps the old way (each answer saved, the form filled again from its kept copy).
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {openPopup} from '../own-popup.js';
import {sessionPlace} from '../targets.js';

/** The pop-up: whether to keep the answers for later applications too. -> true for Save for next time. */
const askKeep = async () => await openPopup({title: t('pagesReadyTab.keepAsk'), buttons: [t('pagesReadyTab.keepYes'), t('pagesReadyTab.keepNo')], popup: 'keep-held-answers'}).answer === 0;

/** After the answers went into the page: one question, whether to keep them. `given`: [{question, value}]. Nothing is saved unless the person says so. */
async function offerToKeep(given, on, item, ask) {
  if (!(await ask())) return;
  for (const one of given) {
    const kept = await Promise.resolve(window.pilot.rememberAnswer(one.question, one.value)).catch(error => ({ok: false, error: String(error?.message || error)}));
    if (!kept?.ok) { on.toast?.(t('pagesReadyTab.answerNotSaved'), kept?.error || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad'); return; }
  }
}

// Why (21 Dec 2026): a drawer row also carries its control (`input`), which Electron's bridge cannot send, so a closed form's Fill it again failed before main could say the page was gone. Only an answer's own fields cross (a value, a tick with its text, or the picks with the field's key).
const sent = ({question, value, key, picks, tick, text}) => ({label: question, ...(typeof tick === 'boolean' ? {key, tick, text} : picks ? {key, picks} : {value})});

/**
 * `item`: the held session; `given`: [{question, value}] typed in the drawer, {question, key, picks} for the options picked of a several-choice question, or {question, tick, key, text} for an agreement ticked there; `on`: the drawer's callbacks (toast); `ask`: the keep question (a test answers it);
 * `more`: something else is still asked; `earlier`: what was written before this one, for the one keep question. -> 'done' (written, the run goes on), 'gone' (the page is not held:
 * fill it again), 'refused' (the page took none of the answers: said in a toast, the form stays as it was), or 'failed' (the call itself failed, e.g. a browser that did not answer: same toast; a pick stays chosen to be sent again).
 */
export async function answerInPage(item, given, on, ask = askKeep, {more = false, earlier = []} = {}) {
  const result = await Promise.resolve(window.pilot.sessionAnswerHeld(item.id, given.map(sent), more)).catch(error => ({ok: false, error: String(error?.message || error)}));
  if (result?.gone) return 'gone';
  if (!result?.ok) {
    const missed = (result?.written || []).filter(each => !each?.ok).map(each => each.label).filter(Boolean);   // the fields that did not take their answer: named, their typed values kept in the drawer
    const said = result?.error || t(result?.tooLong ? 'pagesReadyTab.answerTooLong' : 'pagesReadyTab.answerNotInPage');
    on.toast?.(t('pagesReadyTab.continueFilling'), missed.length ? `${said} ${missed.join(' · ')}` : said, sessionPlace(item), 'warn');
    return missed.some(label => given.some(one => one.question === label)) ? 'refused' : 'failed';   // the page's own no to this field, or anything else (A112)
  }
  for (const one of given) if (result.formOnly?.includes(one.question)) one.formOnly = true;   // remembered on the answer: the keep question may come only after a later one
  if (more) return 'done';   // questions are left: the run waits, and the keep question comes once, after the last
  const keep = [...earlier, ...given].filter(one => one.value !== undefined && !one.formOnly);   // an agreement's tick, this form's own options, or a permit question that names no place (A86) are never kept for another application
  if (keep.length) await offerToKeep(keep, on, item, ask);   // asked after the answers went in: the run already goes on in the page
  return 'done';
}
