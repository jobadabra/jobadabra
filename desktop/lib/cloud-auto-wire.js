// Puts Full automation in the cloud on this Mac (lib/cloud-auto.js, cloud browser runner cs 4/4): which install may send, where its jobs, batch and settings come from, and the outcome take-back that runs
// every minute while an item is out (and once after the start). Registered once from lib/ready-handlers.js, which owns the departure hooks (lock, sleep, shutdown, quit). Nothing here presses Submit.
// Not for the twin, the demo, tests, CI or smoke runs (they never reach the site), and only with Always on. Sending also needs the person's stored yes; collecting what went out before does not. Guards: test/unit/main/cloud-auto.test.js, test/guards/safety/cloud-auto-consent.test.js.
import {cloudOn, maySendApplications, realInstall} from './cloud-on.js';
import {extensionStore} from './store/extension-store.js';
import {backgroundApplyFor} from './background-apply-controller.js';
import {createCloudAuto, keepCloudAuto} from './cloud-auto.js';
import {cloudRunsOf} from './cloud-runs.js';
import {asSent} from './owed-sends.js';
import {ownKeyFor} from './ready-batch.js';
import {keysOf} from './ai/index.js';
import {applyOf, AUTO_DEFAULTS} from '../renderer/apply-settings-model.js';
import * as site from './ready-site.js';

// The controller is made on first use (it opens the store and the hidden browser's bookkeeping): a start with nothing sent never builds it.
const lazy = get => Object.fromEntries(['candidates', 'send', 'unsend', 'closeLocal', 'take'].map(name => [name, (...args) => get()[name](...args)]));

/** The job's stage and its kit's eligibility as this computer knows them. */
export const kitInfoOf = async (store, url, storage = {}) => { const found = asSent(storage, await store.findJob(url)), kit = found ? await store.kit(found.id) : null; return {stage: found?.stage || '', eligible: typeof kit?.eligible === 'boolean' ? kit.eligible : null}; };
/** -> (url, why, {job}): the job becomes Applied, the way every other press writes it. `url` is the app's own address of the job it sent, so it is recorded there; `job`: what else is known of it. */
export const markAppliedOf = storage => async (url, why, {job = {}} = {}) => (await import('./server-env.js')).localEnv(storage).markApplied(url, why, {job: {...job, url}});

export const TAKE_EVERY_MS = 60 * 1000;
/**
 * `build(list)`: lib/ready-batch.js buildBatch over this store; `jobs()`: the kept job list. -> the cloud Full automation (lib/cloud-auto.js), registered for the stop paths.
 * With `app` (main's), the outcome take-back starts: after 20 s, then every minute while an item is out.
 */
export function wireCloudAuto({storage, app = null, build, jobs, log = () => {}, background = () => backgroundApplyFor(storage), site: given = site}) {
  const store = extensionStore(storage);
  const auto = createCloudAuto({storage, eligible: () => cloudOn(storage), reading: realInstall, allowed: () => maySendApplications(storage), side: {...lazy(() => background().cloud), candidates: async () => (await background().cloud.candidates()).filter(entry => !cloudRunsOf(storage)?.holds(entry.session))}, jobs, build, site: given, log,
    kitInfo: url => kitInfoOf(store, url, storage),
    waitMin: () => applyOf(storage.settings()).auto?.waitMin ?? AUTO_DEFAULTS.waitMin,
    ownKey: () => ownKeyFor(storage.settings(), keysOf(storage)),
    markApplied: markAppliedOf(storage)});
  given.onTaken?.(got => auto.heard(got));   // an outcome taken by any /reads call (the cloud read's own) is written here too
  // The person's Stop, Cancel and Applied reach a scheduled run on our servers through the same door (lib/cloud-runs.js).
  for (const name of ['stopFor', 'stopForUrl']) { const own = auto[name]; auto[name] = async what => await cloudRunsOf(storage)?.[name](what) || own(what); }
  keepCloudAuto(storage, auto);
  if (app) {
    const timer = setInterval(() => auto.takeBack(), TAKE_EVERY_MS), first = setTimeout(() => auto.takeBack(), 20000);
    timer.unref?.(); first.unref?.();
  }
  return auto;
}
