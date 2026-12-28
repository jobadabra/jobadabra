// Asks the AI again about the typed answers it could not place (lib/waiting-answers.js): shortly after the app starts and every half hour while some wait. Nothing waits: no call, no cost.
// Its own file: it reads Your details and the AI engine, which lib/learnings.js takes from its caller. Guarded by test/unit/main/learn-later.test.js.
import {anthropicApi} from './ai/anthropic-api.js';
import {client as engineClient} from './ai/index.js';
import {factsOf, fillFact} from './base-facts.js';
import {keptFormsFor, setHandOver} from './kept-forms.js';
import * as learnings from './learnings.js';
import {log} from './log.js';
import {handOver} from './own-answers.js';
import * as verdicts from './question-verdicts.js';
import * as waiting from './waiting-answers.js';

setHandOver(handOver);
const FIRST_MS = 90 * 1000, EVERY_MS = 30 * 60 * 1000;

/**
 * The typed answers the check sent to a detail of the person that holds nothing yet: written there. -> how many.
 * Why (review of #5306): the check has settled them by now, so one whose write fails goes back to wait with its words and one more try; it neither is lost nor fails the person's Save.
 */
export async function fillFacts(storage, owned, {fetcher, url = '', triesOf = () => 0, fill = fillFact} = {}) {
  let filled = 0;
  for (const each of owned || []) {
    try { if (await fill(storage, each.fact, each.value, fetcher)) filled++; } catch (error) {
      waiting.keep(storage, [each], {url, tries: triesOf(each.label) + 1});
      log('learnings', 'a detail could not be written; the answer waits', {error: String(error?.message || error).slice(0, 200)});
    }
  }
  return filled;
}

/**
 * The check of one answer saved in the drawer (lib/questions.js remember `place`): 'joined' a record holds it now; 'differs' it says something else than a confirmed record, or belongs to no record;
 * 'held' it is no answer for other forms yet (a question for the person now, this job's only, private, or beside a confirmed answer); 'unchecked' the AI did not answer; '' no AI is set up.
 * onRecord({question, answer, fresh}): the record that holds it, when joined.
 * held: the application keeps the person's words itself (lib/answer-keeping.js). Without that, a second answer never goes beside a confirmed one and nothing becomes a question: the form that waits needs this answer usable.
 */
export async function placeOne(storage, question, value, {ai = {}, fetcher, held = false, onRecord = () => {}} = {}) {
  const client = ai.client || (ai.apiKey ? anthropicApi(ai.apiKey) : null);
  if (!client) return '';
  const learnt = await learnings.learn(storage, {answers: [{label: question, value, state: ''}], client, fetcher, wait: false, contest: held, asks: held}).catch(() => null);
  if (!learnt?.judged.length) return 'unchecked';
  if (learnt.evidence.length) verdicts.noteLearned(storage, learnt.evidence);
  if (held && (learnt.questions.length || learnt.counts.conflicts || !learnt.evidence.length)) return 'held';
  if (!learnt.evidence.length) return 'differs';
  onRecord(learnt.records[0]);
  return 'joined';
}

/** One more check of what waits, one form at a time. -> how many answers were asked about. Throws what the store throws; the answers keep waiting. */
export async function judgeWaiting(storage, {client = engineClient(storage), fetcher, fill} = {}) {
  const due = waiting.list(storage).filter(each => (each.tries || 0) < waiting.MAX_TRIES);
  if (!client || !due.length) return 0;
  const owned = (await factsOf(storage, fetcher)).map(fact => fact.label);
  const written = due.filter(each => each.written), typed = due.filter(each => !each.written);
  if (written.length) verdicts.noteLearned(storage, await learnings.tidy(storage, {answers: written.map(({label, value}) => ({label, value})), client, owned, fetcher}));
  for (const url of new Set(typed.map(each => each.url))) {
    const answers = typed.filter(each => each.url === url).map(({label, value}) => ({label, value, state: ''}));
    const learnt = await learnings.learn(storage, {answers, client, owned, url, fetcher});
    if (!learnt) continue;
    verdicts.noteLearned(storage, learnt.evidence, {url});
    await fillFacts(storage, learnt.owned, {fetcher, url, fill, triesOf: label => typed.find(each => each.url === url && each.label === label)?.tries || 0});
  }
  return due.length;
}

/** Starts the timer. Not in the demo. A failed round is logged and the next one asks again. */
export function startLearnLater(storage, {demo = false} = {}) {
  if (demo) return;
  const collect = async () => keptFormsFor(storage).handAll();   // what the person answered on forms nobody sent (lib/own-answers.js)
  const round = () => collect().then(() => judgeWaiting(storage)).then(asked => { if (asked) log('learnings', 'asked again about answers that waited', {asked, waiting: waiting.list(storage).length}); })
    .catch(error => log('learnings', 'the answers that wait could not be checked', {error: String(error?.message || error).slice(0, 200)}));
  setTimeout(round, FIRST_MS).unref?.();
  setInterval(round, EVERY_MS).unref?.();
}
