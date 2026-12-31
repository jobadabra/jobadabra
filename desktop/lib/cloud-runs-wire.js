// Puts the scheduled runs on our servers (lib/cloud-runs.js) on this computer: which install may send, where the jobs, the batch and the schedule come from, and when it looks (every minute while something is out, at start, at
// wake and unlock). Registered once from lib/ready-handlers.js, which owns the departure hooks. Nothing here presses Submit. Not for the twin, the demo, tests, CI or smoke runs. Guard: test/guards/safety/cloud-runs.test.js.
import {randomUUID} from 'node:crypto';
import {ownKeyFor} from './ready-batch.js';
import {backgroundApplyFor} from './background-apply-controller.js';
import {cloudAutoOf} from './cloud-auto.js';
import {owesNo, repeatNo} from './cloud-consent-site.js';
import {maySendApplications, realInstall} from './cloud-on.js';
import {createCloudRuns, keepCloudRuns} from './cloud-runs.js';
import {keysOf} from './ai/index.js';
import {cloudMarks, nextApplyAt, prepared} from './scheduled-apply.js';
import {createScheduledReport} from './scheduled-report.js';
import {applyOf, AUTO_DEFAULTS} from '../renderer/apply-settings-model.js';
import * as site from './ready-site.js';
import * as pipeline from './pipeline.js';
import * as engine from './store/engine.js';

const LOOK_MS = 60 * 1000, FIRST_MS = 15 * 1000;

/** `build(list)`: lib/ready-batch.js buildBatch over this store; `jobs()`: the kept job list; `kitInfo(url)` -> {stage, eligible}. With `app` (main's) the looks start. -> the runs (lib/cloud-runs.js). */
export function wireCloudRuns({storage, app = null, powerMonitor = null, build, jobs, kitInfo, log = () => {}, site: given = site, background = () => backgroundApplyFor(storage), report = createScheduledReport(storage), now = Date.now, markApplied}) {
  const apply = () => applyOf(storage.settings());
  const side = Object.fromEntries(['adopt', 'adoptFilled', 'tellServed', 'tellNotTaken', 'release', 'relist', 'letGo', 'savedServed', 'take', 'heldPress', 'servedEnd', 'savedHere', 'keepAgain'].map(name => [name, (...args) => background().cloud[name](...args)]));   // the controller is made on first use
  const runs = createCloudRuns({storage, allowed: () => maySendApplications(storage), side, build, log, now, uuid: () => randomUUID().slice(0, 8), report, markApplied, closed: url => pipeline.closePosting(storage, url, engine.call),
    schedule: {...cloudMarks(storage, now), next: kind => (kind === 'apply' && !apply().autoConfirmedAt ? null : nextApplyAt(storage.settings(), kind, now())), pick: (kind, options) => prepared(storage, kind, jobs(), options)},
    site: given, ownKey: () => ownKeyFor(storage.settings(), keysOf(storage)),
    config: mode => ({...apply(), mode, chosenAt: new Date(now()).toISOString()}),
    stamp: async (job, built, named) => { const {stage = '', eligible = null} = await kitInfo(job.url).catch(() => ({})), {autoConfirmedAt: confirmed, allowIneligible, auto} = apply(), at = new Date(now()).toISOString(), autoConfirmedAt = named ? at : confirmed;   // a named send is confirmed by its own question
      return {stage, kit: {...built.kit, eligible}, item: {job: job.code, url: job.url, session: job.session, state: 'queued', manualOverride: false, mode: 'auto', chosenAt: at, autoConfirmedAt, queuedAt: now(), waitMin: auto?.waitMin ?? AUTO_DEFAULTS.waitMin, allowIneligible: allowIneligible === true}}; }});
  keepCloudRuns(storage, runs);
  if (app && realInstall()) {
    let locked = false;
    const look = options => lookOnce(storage, runs, options).catch(error => log('scheduled run: the look failed', {error: String(error?.message || error).slice(0, 120)}));
    const timer = setInterval(() => look(), LOOK_MS), first = setTimeout(() => look({all: true}), FIRST_MS);
    timer.unref?.(); first.unref?.();
    powerMonitor?.on('lock-screen', () => { locked = true; });
    powerMonitor?.on('unlock-screen', () => { locked = false; runs.back({all: true}); });
    powerMonitor?.on('resume', () => runs.back({all: !locked}));   // awake behind a locked screen: nobody is here, only a run that is due is asked for
  }
  return runs;
}

/** One look: what is out comes back; while the site has not confirmed the person's no, the no is told again instead, with the results collected before its deletion. `tell`: the site call (tests). */
export const lookOnce = (storage, runs, options, {tell = () => repeatNo(storage), auto = cloudAutoOf(storage)} = {}) => (owesNo(storage) ? eraseKeepingResults(storage, runs, tell, auto) : runs.back(options));

/**
 * Deletes what our servers hold, without losing what they did: the results first, then the deletion (`erase` -> {ok, ...}), then the presses the site still tells after it. -> erase's own answer with `unchecked`: how many applications
 * may have been sent and are still being asked for. A deletion that failed changes nothing.
 */
export async function eraseKeepingResults(storage, runs, erase, auto = cloudAutoOf(storage)) {
  await auto?.takeBack();
  await runs?.beforeDelete();
  const done = await erase();
  if ((!done.ok && !done.partly) || !runs) return done;
  const {sent = {}, ...rest} = storage.settings().cloudAuto || {};
  storage.saveSettings({cloudAuto: {...rest, sent: {}, started: false}});
  return {...done, unchecked: await runs.afterDelete(sent) || 0};
}
