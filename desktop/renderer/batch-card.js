// The Apply batch while it prepares (owner, 16 Dec 2026: "what is happening actually? It's a bit confusing"; "can [this] also go in the background?"): its card in
// Application sessions says the real step ("Tailoring CV 2 of 6: <job>"), a bar when the count is known, "still working · 2 min" so a wait is never silent, why fewer
// jobs go on than were asked ("6 of 10: 4 no longer open"), and the AI's own words when the AI stopped it. Pure, so test/unit/renderer/batch-card.test.js checks it;
// renderer/pages/sessions.js draws it. Fed by main's 'applyBatch' event (lib/apply-batch-state.js).
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {sessionTime} from './session-time.js';
import {MODES} from './apply-settings-model.js';

const w = (key, values) => t(`pagesApplyBatch.${key}`, values);
const elapsed = (start, now) => {
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  return seconds < 60 ? `${seconds} s` : t('pagesShortActivity.m4', {value1: Math.floor(seconds / 60), value2: seconds % 60});
};
const START_STEPS = {browser: 'pagesApplyBatch.opening', tailor: 'pagesTailorFirst.pillBusy', readiness: 'pagesJobs.checkingReadiness', queue: 'pagesApplyBatch.singleQueue'};

/** A single application's card before its session is ready. Its clock starts at the user's Apply press. */
export function singleStartView(start, now = Date.now()) {
  return {title: [start.company, start.title].filter(Boolean).join(' · '), pill: {label: w('pill'), tone: 'info', dot: true},
    note: t(START_STEPS[start.phase]), timing: elapsed(start.began, now), share: null, action: null};
}

/** Whether an Apply press is underway before its application sessions appear. */
export const applyingProgress = state => state.applyBatch?.state === 'preparing' || state.applyStarts?.size > 0;
export const STILL_AFTER_MS = 60_000;   // a step quiet this long says how long it has been working

/** Why fewer jobs went on than were asked: "6 of 10: 4 no longer open, 1 not eligible", or '' when none were left out. */
export function leftOut({asked = 0, kept = 0, left = {}, error = '', leftJobs = []} = {}) {
  const credits = leftJobs.length ? leftJobs.reduce((n, item) => n + (item.why === 'credits' ? item.count || 1 : 0), 0) : /no credit|quota/i.test(error) ? left.failed : 0;
  if (credits) left = {...left, failed: left.failed - credits};
  const reasons = ['closed', 'ineligible', 'failed'].filter(why => left[why] > 0).map(why => w(why, {count: left[why]}));
  if (credits) return [w('aiFailed', {count: credits}), ...reasons].join(', ');
  return reasons.length && kept < asked ? w('left', {kept, asked, reasons: reasons.join(', ')}) : '';
}

/** Whether `next` is a batch the app has just begun (its first state: preparing, reading the list) after `prev`: then "Preparing N applications in the background" is said once. */
export const justBegun = (prev, next) => next?.state === 'preparing' && next.step === 'list' && !next.at && !(prev?.state === 'preparing' && prev.since === next.since);
/** The toast for a batch just begun: {title, body}; the title names the batch's apply mode ("… in the background · Full automation"). */
// Why (17 Dec 2026, owner: the dialog closed with no word on which mode went; 22 Dec 2026, A197): the toast says this batch's own mode, and a batch of one names its job as its place.
export const begunToast = batch => ({title: [w('started', {count: batch.asked || batch.count || 0}), MODES.find(mode => mode.id === batch.mode)?.title].filter(Boolean).join(' · '), body: w('startedText'),
  target: {view: 'sessions', ...(batch.asked === 1 && batch.jobCodes?.length === 1 ? {job: batch.jobCodes[0]} : {})}});

/** One batch state -> {title, pill: {label, tone, dot}, dock: the folded dock's words, note, more, share (0..1 or null), action: 'stop' | 'ai' | 'check' | 'again' | null}, or null when there is no batch to show. */
export function batchView(batch, now = Date.now()) {
  const view = cardOf(batch, now);
  // Why (17 Dec 2026, the owner's 10-job batch "stuck at 1 preparing" for 20 min): the folded dock's header said "preparing" for every state, also a batch held for the person's check;
  // it now says the card's own state: preparing only while it prepares, the check's title while it waits for the person.
  return view && {...view, dock: view.action === 'stop' ? w('dock', {count: 1}) : view.action === 'check' ? view.title : view.pill.label};
}
function cardOf(batch, now) {
  if (!batch || !['preparing', 'stopped', 'check', 'ended'].includes(batch.state)) return null;
  // Why (17 Dec 2026, the owner's app quit mid-batch on 16 Dec): a batch the app's quit cut off is said at the next start, with Start again (lib/apply-batch-state.js resumed).
  if (batch.state === 'ended') return {title: w('stopped'), pill: {label: w('endedPill'), tone: 'warn', dot: false}, note: w('ended', {count: batch.asked || 0}), more: '', share: null, action: 'again'};
  if (batch.state === 'check') return {title: w('checkTitle', {count: batch.kept || batch.count || 0}), pill: {label: w('needsYou'), tone: 'warn', dot: false}, note: w('checkText'), more: leftOut(batch), share: null, action: 'check'};
  const title = batch.state === 'stopped' ? [w('stopped'), sessionTime(batch.stoppedAt)].filter(Boolean).join(' · ') : w('title', {count: batch.count || batch.asked || 0}), more = leftOut(batch);
  if (batch.state === 'stopped' && batch.byYou) return {title, pill: {label: w('stopped'), tone: 'neutral', dot: false}, note: w('stoppedYou'), more, share: null, action: null};
  if (batch.state === 'stopped') return {title, pill: {label: w('stoppedPill'), tone: 'warn', dot: false}, note: String(batch.error || '').slice(0, 240), more, share: null, action: 'ai'};
  return preparationOf(batch, title, more, now);
}

function preparationOf(batch, title, more, now) {
  const {step = 'list', at = 0, total = 0, job = '', since = now} = batch;
  const words = step === 'kit' || step === 'tailor' ? w(step, {at, total, job}) : w(step === 'queue' ? 'queue' : 'list');
  const quiet = now - since, minutes = Math.floor(quiet / 60_000);
  const note = !Number.isFinite(batch.began) && quiet >= STILL_AFTER_MS ? `${words} · ${w('still', {minutes: Math.max(1, minutes)})}` : words;
  const share = (step === 'kit' || step === 'tailor') && total ? Math.max(0, Math.min(1, (at - 1) / total)) : null;
  const timing = Number.isFinite(batch.began) ? w('timing', {elapsed: elapsed(batch.began, now), step: elapsed(since, now)}) : '';
  return {title, pill: {label: w('pill'), tone: 'info', dot: true}, note, timing, more, share, action: 'stop'};
}

/**
 * The batch held for the person's check (Full automation's form check): the card's state from the batch as it was (`batch`, or null when the app already cleared it) and the app's
 * answer `result` ({check: {jobs}}). Its count is the check's own jobs. Why (QA report 18 Dec 2026, #04): the app ends the batch before the check reaches the card, so it read "(0)".
 */
export function heldForCheck(batch, result) {
  const count = Array.isArray(result?.check?.jobs) ? result.check.jobs.length : batch?.kept || batch?.count || 0;
  return {...(batch || {}), state: 'check', kept: count, count, asked: batch?.asked || count};
}

/** Actions and disclosure for a stopped batch, independent of the sessions list. */
export function batchControls(batch) {
  const view = batchView(batch);
  const restart = view?.action === 'ai' && batch.aiStop && batch.recovered;
  return {action: restart ? 'restart' : view?.action, jobs: batch?.leftJobs || []};
}
