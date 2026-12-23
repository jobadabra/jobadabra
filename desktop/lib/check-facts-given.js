// What the form check's look-up (lib/check-facts.js) reads: the person's texts exactly as a fill gets them (lib/server-env.js localEnv), the CV, the AI and each job's employer, title and place.
// Guard: test/unit/main/check-facts.test.js.
import * as cvlib from './cv.js';
import {anthropicApi} from './ai/anthropic-api.js';
import {log as appLog} from './log.js';
import {extensionStore, matchAt} from './store/extension-store.js';
import * as viewCache from './view-cache.js';
import {lookUp} from './check-facts.js';

const text = value => Promise.resolve(value).then(got => String(got || ''));
/** {profile, standard, cvFacts, cv}. Throws when the Profile or the answers cannot be read: a look-up without them would keep "open" for a question they answer. */
export async function givenOf(storage) {
  const env = (await import('./server-env.js')).localEnv(storage);   // loaded when needed: it pulls in the extension's whole server side
  const [profile, standard, cvFacts] = await Promise.all([text(env.PROFILE_TEXT), text(env.ANSWERS_TEXT), text(env.CV_FACTS_TEXT)]);
  return {profile, standard, cvFacts, cv: cvlib.baseCv(storage)};
}
/** One job as the look-up says it, from the job list the window last read, else the store; {} when neither knows it. */
export async function jobOf(storage, url) {
  if (!url) return {};   // a question of no one job (lib/ask-sources.js)
  const job = (viewCache.recall(storage, 'jobs')?.result?.jobs || []).find(each => each.url === url) || await matchAt(storage, url).catch(() => null) || await extensionStore(storage).findJob(url);
  return job ? {company: job.company || '', title: job.title || '', place: job.location || ''} : {};
}
/** The look-up a check uses: lookUp's answer for `open` ([{url, label}]) on the match's own AI ({client, apiKey}, lib/question-ai.js), or null when the person's texts could not be read. Never throws. */
export async function savedFactsFor(storage, open, ai = {}) {
  const client = ai.client || (ai.apiKey ? anthropicApi(ai.apiKey) : null);
  try { return await lookUp(storage, open, {given: await givenOf(storage), client, jobOf: url => jobOf(storage, url), log: appLog}); }
  catch (error) { appLog('apply', 'check facts: the saved facts could not be read', {error: String(error?.message || error).slice(0, 200)}); return null; }
}
