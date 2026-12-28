// What happens to an answer typed in the drawer once it is in the page: saved for the next applications when the app's own verdict says it is reusable, otherwise kept with this application only.
// Why (owner, 22 Dec 2026: "The saving decision should happen automatically"; the pop-up "Use what you typed for your next applications too?" also came for a question judged one_job and listed nothing): the person is not asked.
// The verdict is the AI's, kept in settings.questionVerdicts (lib/question-verdicts.js); a question never judged, a sensitive one, an agreement, the person's own words or this role's pay stay with this application.
import {cached, ensure, isJobOnly, isOld} from './question-verdicts.js';
import {noteAnswered} from './answered-again.js';
import {learnedNow} from './learned-told.js';
import {keyOf} from '../renderer/question-filter.js';
import {filedAs} from './same-question.js';

/** Asks the AI for the verdict of one question that has none; kept by lib/question-verdicts.js like every other. */
export const judgeOne = (storage, question, ai) => ensure(storage, [question], {ai, marketScope: true});

/** Whether the app's own verdict lets an answer to `question` be reused on other applications. Never on a guess: no verdict, no saving. */
export const reusable = (storage, question) => !whyNot(storage, question);

// Its own verdict, else the one its cut beginning was given (A334).
const entryOf = (storage, question) => { const known = cached(storage); return filedAs(question).map(text => known[keyOf(text)]).find(Boolean); };

// Whether the AI is asked before the answer is filed: no verdict yet, or "one job" said under older rules (24 Dec 2026: "Outline your practical experience with Linux" and its like, judged on 16 Dec, still sent each answer
// to one job; made-up questions of that shape, asked today, are the person's). "Only this job" is the person's own word and stays.
function toJudge(storage, question) {
  const entry = entryOf(storage, question);
  return !entry || (entry.reuse === 'one_job' && isOld(entry) && !isJobOnly(entry));
}

/** Why an answer to `question` is not reused, in fixed words for the log; '' when it is. */
function whyNot(storage, question) {
  const entry = entryOf(storage, question);
  if (!entry) return 'not judged';
  if (entry.reuse === 'consent') return 'consent';
  if (entry.sensitive !== false) return 'sensitive';   // before 'one job': what is private is never brought anywhere else (#5285 review)
  if (entry.reuse === 'details' && !isJobOnly(entry)) return 'a detail';   // a permit, a contact field, the notice: Your details answers it on every form
  if (entry.reuse !== 'reusable' || isJobOnly(entry)) return 'one job';
  if (entry.person_only === true) return 'only the person';
  return entry.marketPay === true ? 'this role pay' : '';
}

// Saved for next time: a record that is new counts for the one "Learned N new things" (lib/learned-told.js); its words go back to the row's line.
function savedAs(found) {
  if (!found) return {ok: true, saved: true};
  const {fresh, ...record} = found;
  if (fresh) learnedNow(1);
  return {ok: true, saved: true, record};
}

/**
 * One answer after it went into the page. `deps`: remember(storage, question, answer, undefined, options) saves it as a standard answer, `forms.answerMine(session, question, answer)` keeps it with its application,
 * `declare(storage, question, answer)` keeps an office-days or declaration answer in Your details (lib/declarations.js), `log(area, text, fields)`. -> {ok: true, saved: true} saved for next time; {ok: true, saved: false, here} kept with this application (`here`: false when that form has no one place for it, so nothing holds it; `error` when a save that should have happened failed).
 * The log line carries the scope only, never a word of the question or of the answer (catch-problems-first: a stranger's failed save is found without asking them).
 */
export async function keepAnswer(storage, question, answer, session, parts) {
  const kept = await keepIt(storage, question, answer, session, parts);
  noteAnswered(storage, [question], kept.saved ? 'saved' : 'job', {url: parts.forms?.formOf?.(session)?.jobUrl || ''});
  return kept;
}
async function keepIt(storage, question, answer, session, {remember, forms, log, declare, judge, options = {}}) {
  // Why (A334, owner, 24 Dec 2026: "Let's make sure all the knowledge is preserved."): a question met for the first time had no verdict, so its answer stayed with one job for good. It is judged now, once; a busy AI leaves it as before.
  if (judge && toJudge(storage, question)) {
    if (session) forms.answerMine(session, question, answer);   // held with its job before the AI is asked: a quit or a slow AI loses nothing
    await Promise.resolve(judge(question)).catch(() => {});
  }
  const why = whyNot(storage, question), next = !why;
  let failed = '';
  // Office days and declarations have their own place (owner, 23 Dec 2026). An agreement, a private trait or a question never judged (it may be one) never goes there.
  if (declare && next === false && !['not judged', 'consent', 'sensitive'].includes(why)) {
    const kept = await declare(storage, question, answer).catch(error => ({error: String(error?.message || error)}));
    if (['office_days', 'declaration'].includes(kept.kind)) { log('answers', 'drawer answer kept', {scope: 'details', kind: kept.kind}); return {ok: true, saved: true}; }
    failed = kept.error || '';
  }
  if (next) {
    const result = await remember(storage, question, answer, undefined, {...options, held: Boolean(session)}).catch(error => ({ok: false, error: String(error?.message || error)}));
    if (result?.ok !== false && !result?.held) { log('answers', 'drawer answer kept', {scope: 'next'}); return savedAs(result.record); }
    failed = result.held ? '' : result.error || 'not saved';   // held: the shared check (lib/learn-later.js placeOne) says it is no answer for other forms yet, so it stays with this one
  }
  const here = Boolean(session) && forms.answerMine(session, question, answer) === true;
  log('answers', failed ? 'drawer answer not saved for next time' : here ? 'drawer answer kept' : 'drawer answer held nowhere', {scope: 'job', why: why || (failed ? 'save failed' : 'not for others yet')});
  return failed ? {ok: true, saved: false, here, error: failed} : {ok: true, saved: false, here};
}
