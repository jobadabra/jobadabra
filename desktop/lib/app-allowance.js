// The free allowance, the health line and visit scoring (moved out of main.js, 8 Oct 2026): where the user stands (the license state), the guard before new work starts,
// scoring the jobs read in Chrome now, and the once-a-day health line with anonymous counts. The license, storage and telemetry are reached through getters.
// Guards: the license, health-line and visit-scoring tests in desktop/test.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/allowance-notices.js';
import * as pipeline from './pipeline.js';
import * as terminals from './terminals.js';
import * as viewCache from './view-cache.js';
import * as aiFree from './ai-free.js';
import {createPlan} from './plan.js';
import {createAiCaps} from './ai-caps.js';
import {onRefused, setGate} from './ai/refusals.js';
import {log as appLog} from './log.js';
import {reportedEngine} from './ai/names.js';
import {keyHealth as keyHealthOf, watchKeyHealth} from './ai-key-health.js';
import {watchPlanHealth} from './plan-health.js';
import {watchPaused} from './ai-paused.js';
import {watchOwed} from './ai-owed.js';
import {cloudRuns} from './demo.js';
import {aiReadyOf} from './pipeline-args.js';
import {stopReason, stopText} from '../i18n/ai-stop-words.js';
import {getLocale} from '../i18n/index.js';
import * as claudeCode from './claude-code.js';

/** Did the provider refuse the AI key saved for the engine the person chose? {rejected, engine, at} (lib/ai-key-health.js). */
export const keyHealth = storage => keyHealthOf(storage, claudeCode.engine(storage.settings(), !!storage.secret('ANTHROPIC_API_KEY')));

export function createAppAllowance(ctx) {
  const {DEMO, getLicense, log, getStorage, getTelemetry, toWindow} = ctx;
  const HEALTH_VERSION = 6;  // bump when the daily health line gets new fields (2: outcome counts, 3: runsOk/runsFailed, 4: allowance, 5: licenseId, 6: checks)
  // The Pro plan (lib/plan.js), made when first asked: the storage may not exist yet when this is built.
  let planOnce = null;
  const getPlan = () => (planOnce ||= createPlan(getStorage(), {stored: DEMO}));
  // Where the user stands (demo mode: a fixed fictional state for screenshots). A Pro account (the site says so, kept 14 days offline) is licensed with no limit; `proMode` says the plan is on at all.
  const licenseState = () => {
    const base = DEMO ? {licensed: false, license: null, keyProblem: '', used: 12, limit: 20, daysLeft: 41, ended: false} : getLicense().state();
    const plan = getPlan().state(), proMode = ['test', 'live'].includes(plan.mode) ? plan.mode : undefined;
    if (!base.licensed && plan.plan === 'pro') return {...base, licensed: true, license: {id: 'pro', name: 'Pro', kind: 'pro', until: null}, ended: false, proMode, pro: {creditPercent: plan.hasCredit === false ? null : plan.creditPercent, warn: plan.warn, hasCredit: plan.hasCredit !== false, package: plan.package || null, included: plan.source === 'promo', ourAi: aiFree.inCharge(getStorage().settings())}};   // ourAi: the sidebar bar is the credit left (renderer/license-chip.js)
    return {...base, proMode, offer: plan.offer};
  };
  // Free AI's lines for this install (lib/ai-caps.js): a line reached refuses new AI starts below; found after a run or a refused call, the window opens the top-up dialog.
  // pro: the dialog's words follow the plan, never "Free … Upgrade to Pro" to someone who is Pro (owner, 14 Dec 2026, his own app after a restart).
  const isPro = () => licenseState().license?.kind === 'pro';
  const tellCap = cap => toWindow('aiCap', {...cap, pro: isPro()});
  const aiCaps = createAiCaps({getStorage, getPlan, onCapped: cap => tellCap(cap), log: line => appLog('allowance', line)});
  // Main calls it once: every run's end and every refused AI call ask the site which line was reached.
  // An AI call on a known line is stopped before it goes out, and says so (the window opens the dialog, at most once in a while for steps nobody pressed).
  // Why (17 Dec 2026, owner: "always, no matter where we are in the app/process, as long as we detected this, to pop up this problem to the user, as it's a real blocker"; "Build it"):
  // a new AI stop, heard from any AI call (lib/ai-paused.js), opens the window's pop-up on whatever screen is open (renderer/pages/ai-needed-ask.js); behind another app, a system
  // notification too, and the pop-up waits for the person's return. Once per stop, never per call.
  const tellStop = ({notify, isFocused}) => stop => {
    const reason = stopReason(stop, getLocale());
    toWindow('aiStopped', {engine: stop.engine, reason});
    if (!isFocused?.()) notify?.(stopText(getLocale(), 'aiStoppedTitle'), reason.charAt(0).toUpperCase() + reason.slice(1), {card: 'ai'}, 'bad', {system: true});
    appLog('ai', 'the AI stopped: the window was told', {engine: stop.engine, reason: stop.reason});
  };
  const watchAiCaps = ({notify = null, isFocused = null} = {}) => {
    if (DEMO) return;
    pipeline.onRunEnd(() => { aiCaps.check({force: true}).catch(() => {}); });
    setGate(() => aiCaps.known());
    onRefused(({cap}) => (cap ? tellCap(cap) : aiCaps.heard()));
    watchKeyHealth(getStorage, {onRejected: engine => { appLog('ai', `the ${engine} key was refused (401)`); toWindow('aiKeyRejected', {engine}); }});   // one rejected call tells Connections and the window
    watchPlanHealth(getStorage, {onSignedOut: family => appLog('ai', `a task said the ${family} plan is signed out`)});   // Settings' plan card and the AI question read it
    watchPaused(getStorage, {onNew: tellStop({notify, isFocused}), log: appLog});   // any AI call's final stop keeps the "AI paused" line and is said once; a good answer ends it
    // The AI back: the scores a cut-off search is owed are made, once (lib/ai-owed.js). While Always on runs the searches, its own run scores them.
    watchOwed(getStorage, {ready: storage => aiReadyOf(storage) && !cloudRuns(storage.settings(), DEMO), busy: () => !!pipeline.running(),
      start: (storage, {max, send}) => pipeline.scoreQueue(storage, log, 'schedule', {max, send})});   // nobody pressed it
  };
  // Guard for what starts NEW work (Prepare kit, Fill in Chrome / Apply with Claude, manual searches): once the free allowance
  // is over and there is no key, the window says so and the action answers with why. Never used for what is already under way.
  // Each refusal is logged (once a minute per reason), so a press that started nothing can be told from one that never arrived (26 Oct 2026: no line at all).
  let loggedRefusal = {why: '', at: 0};
  const refuse = (why, answer) => {
    if (loggedRefusal.why !== why || Date.now() - loggedRefusal.at > 60000) { appLog('allowance', `refused a new start: ${why}`); loggedRefusal = {why, at: Date.now()}; }
    return answer;
  };
  // Our AI cannot take a new step: Pro's credit gone, or a Free AI line reached (also for what the trial never stops, e.g. Check mail). -> the refusal or null.
  function aiBlock(state = licenseState()) {
    // Pro's credit is gone and our AI is the engine: no free fallback, top-up or own key (an application in progress finishes; this guards what starts new).
    // included: Pro by a promo code has our AI with no credit and no daily line (owner, 14 Dec 2026: "Pro lane, no daily cap"), so no credit is asked for.
    const needsCredit = !DEMO && !state.pro?.included && aiFree.inCharge(getStorage().settings());
    if (needsCredit && state.pro?.hasCredit === false) return refuse('no AI credit', {ok: false, credit: true, error: t('helperMore.noCreditBlock')});
    if (needsCredit && state.pro?.warn === 0) return refuse('AI credit used up', {ok: false, credit: true, error: t('helperMore.creditUsed')});
    const cap = DEMO ? null : aiCaps.known();
    if (cap) return refuse(`Free AI ${cap.capped} line reached`, {ok: false, credit: true, cap: cap.capped, resetsAt: cap.resetsAt, pro: state.license?.kind === 'pro', error: cap.message || t('allowanceNotice.unavailable')});
    return null;
  }
  function allowanceBlock() {
    const state = licenseState(), ai = aiBlock(state);
    if (ai) return ai;
    if (DEMO || !state.ended) return null;
    toWindow('allowance', state);
    return refuse('trial over', {ok: false, allowance: true, error: t('allowanceNotice.trialOver')});
  }
  // The same guard for a press, after asking the site where Free AI stands (at most once a minute, ~2 s at worst; offline: the last answer).
  async function allowanceGate() {
    if (!DEMO) await aiCaps.check({quiet: true});
    return allowanceBlock();
  }
  async function aiGate() {
    if (!DEMO) await aiCaps.check({quiet: true});
    return aiBlock();
  }
  // Jobs read in Chrome that match the search are scored now, by a search started at once (owner, 7 Oct 2026: "Read 5 jobs, but my Jobs count
  // never grows": they waited for the next scheduled check). Pages read in Chrome stay on this Mac, so with Always on they wait for a local search.
  const readSites = new Map();   // Read with Claude session id -> the addresses it reads
  function scoreVisitJobs(fits, by) {
    if (!fits || allowanceBlock()) return;
    // A light run that reads only the pages read in Chrome (src/daily.py --only-visits), first in the queue: about a minute, not a full search
    // behind a long Find new employers (owner, 7 Oct 2026: "why is Find new employers needed?"). With Always on too: those pages stay on this Mac.
    appLog('visit', 'scoring the jobs read in Chrome now, first in the queue', {fits, by});
    pipeline.scoreVisits(getStorage(), log);
  }
  // Once a day: version, OS, which features are on (never keys), a few counts, so reports can be read in context.
  function healthOnce() {
    // Once a day, and again the same day when the line's content changed (HEALTH_VERSION), so new counts arrive at once.
    const settings = getStorage().settings(), today = `${new Date().toISOString().slice(0, 10)}|${HEALTH_VERSION}`;
    if (!getTelemetry()?.enabled() || settings.telemetryHealthAt === today) return;
    getStorage().saveSettings({telemetryHealthAt: today});
    const has = name => !!getStorage().secret(name);
    getTelemetry().record('health', {ai: has('ANTHROPIC_API_KEY'), aiEngine: reportedEngine(getStorage(), getPlan().state().plan), notion: has('NOTION_TOKEN'), telegram: has('TELEGRAM_BOT_TOKEN'),
      serpapi: has('SERPAPI_API_KEY'), alwaysOn: !!settings.cloud?.repo, theme: settings.theme || 'dark',
      sessions: terminals.list().length, runsKept: pipeline.runs(getStorage()).length, ...outcomes(settings), ...allowanceHealth(), ...getTelemetry().takeRuns(), ...getTelemetry().takeLooks()});
  }
  // The allowance on the health line, to measure it: licensed or not, the license kind and its random id (never the
  // name: only the owner can map an id to a person, in his private Notion 🔑 Licenses via tools/license.py sync),
  // applications used, days left, and whether the free allowance has ended.
  function allowanceHealth() {
    const state = licenseState();
    return {licensed: state.licensed, licenseKind: state.license?.kind || 'none', licenseId: state.license?.id || '', applicationsUsed: state.used, freeDaysLeft: state.daysLeft, allowanceEnded: state.ended};
  }
  // How much Jobadabra helped, as anonymous counts (no company, no job title): open matches and good fits, forms the
  // extension filled, and the funnel (ever reached: applied, a human reply, screening, interviews, offers). From the
  // last Jobs and Focus reads (lib/view-cache.js), so nothing extra is read from Notion.
  function outcomes(settings) {
    const jobs = viewCache.recall(getStorage(), 'jobs')?.result?.jobs || [];
    const steps = viewCache.recall(getStorage(), 'focus')?.result?.focus?.funnel?.steps || [];
    const reached = name => steps.find(step => step.step.includes(name))?.reached ?? null;
    return {matches: jobs.length, goodFits: jobs.filter(job => job.fit >= 70).length, formsFilled: settings.formsFilled || 0,
      prepared: reached('Prepared'), applied: reached('Applied'), replies: reached('Human reply'), screenings: reached('Screening'),
      interviews: reached('Interviews'), offers: reached('Offer')};
  }
  return {licenseState, allowanceBlock, allowanceGate, aiGate, aiCaps, watchAiCaps, readSites, scoreVisitJobs, healthOnce, getPlan};
}
