// Asks the AI again about the typed answers it could not place (lib/waiting-answers.js): shortly after the app starts and every half hour while some wait. Nothing waits: no call, no cost.
// Its own file: it reads Your details and the AI engine, which lib/learnings.js takes from its caller. Guarded by test/unit/main/learn-later.test.js.
import {anthropicApi} from './ai/anthropic-api.js';
import {client as engineClient} from './ai/index.js';
import {factsOf, fillFact} from './base-facts.js';
import * as learnings from './learnings.js';
import {log} from './log.js';
import * as verdicts from './question-verdicts.js';
import * as waiting from './waiting-answers.js';

const FIRST_MS = 90 * 1000, EVERY_MS = 30 * 60 * 1000;

/** The typed answers the check sent to a detail of the person that holds nothing yet: written there. -> how many. */
export async function fillFacts(storage, owned, {fetcher} = {}) {
  let filled = 0;
  for (const each of owned || []) if (await fillFact(storage, each.fact, each.value, fetcher)) filled++;
  return filled;
}

/**
 * The check of one answer saved in the drawer (lib/questions.js remember `place`): 'joined' a record holds it now; 'differs' it says something else than a confirmed record, or belongs to no record;
 * 'unchecked' the AI did not answer; '' no AI is set up. Never puts a second answer beside a confirmed one: the form that waits needs this answer usable.
 */
export async function placeOne(storage, question, value, {ai = {}, fetcher} = {}) {
  const client = ai.client || (ai.apiKey ? anthropicApi(ai.apiKey) : null);
  if (!client) return '';
  const learnt = await learnings.learn(storage, {answers: [{label: question, value, state: ''}], client, fetcher, wait: false, contest: false}).catch(() => null);
  if (!learnt?.judged.length) return 'unchecked';
  if (!learnt.evidence.length) return 'differs';
  verdicts.noteLearned(storage, learnt.evidence);
  return 'joined';
}

/** One more check of what waits, one form at a time. -> how many answers were asked about. Throws what the store throws; the answers keep waiting. */
export async function judgeWaiting(storage, {client = engineClient(storage), fetcher} = {}) {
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
    await fillFacts(storage, learnt.owned, {fetcher});
  }
  return due.length;
}

/** Starts the timer. Not in the demo. A failed round is logged and the next one asks again. */
export function startLearnLater(storage, {demo = false} = {}) {
  if (demo) return;
  const round = () => judgeWaiting(storage).then(asked => { if (asked) log('learnings', 'asked again about answers that waited', {asked, waiting: waiting.list(storage).length}); })
    .catch(error => log('learnings', 'the answers that wait could not be checked', {error: String(error?.message || error).slice(0, 200)}));
  setTimeout(round, FIRST_MS).unref?.();
  setInterval(round, EVERY_MS).unref?.();
}
