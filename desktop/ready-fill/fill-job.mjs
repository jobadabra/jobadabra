// One job of the night (private spec jobadabra-lab:docs/specs/2026-10-17-ready-to-send.md): open the job's form (the address the app's Apply opens, lib/form-address.js) in a tab of the night's browser, ask the real extension to fill it the way the app's "Apply" does (the address hash, then the panel's Fill
// button), and read what it reported to the stand-in. The tab stays open, filled, for the morning. Nothing here presses Submit or an account button: the extension copy holds the account press and no-submit.mjs refuses a submission.
// -> {state, filled, left, open (the required questions left empty, stand-in.mjs openOf), humanCheck (true | false | null: could not be judged), wall, ms}, never a field value. Guard: desktop/test/unit/ready-fill/ready-fill.test.js (classify) and the one-night image check (hosted/ready-fill/image-check.mjs in jobadabra-web).
import {formUrl} from '../../desktop/lib/form-address.js';   // in the image: /desktop/lib, reached by the same path from /night
import {startFillVideo} from './fill-video.mjs';

const FILL_HANG = 4;
const FILL_BUTTON = /^(fill anyway|fill this form|fill again)$/i;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// The extension's own word on whether a read, a fill or a page move is under way (extension/busy.js). A worker that cannot be asked is not at work.
const extensionBusy = async context => !!await context.serviceWorkers?.()[0]?.evaluate(() => globalThis.jobadabraBusy?.()).catch(() => false);

// The extension's own fixed sentence for a posting that is closed or gone (extension/ladder/site-broken.js brokenNeed; desktop/test/unit/ready-fill/ready-fill.test.js keeps the two in step).
export const CLOSED_NEED = /^This posting is (closed|gone)/;
// Pure: the outcome word from what the extension reported. `outcome` is the stand-in's {filled, left, role} or null; `panel` says whether the extension's panel appeared and offered Fill.
export function classify({outcome, panel, role, stuck = null, endedOn = ''}) {
  if (!outcome?.filled && stuck?.why === 'site_broken' && CLOSED_NEED.test(stuck.needs || '')) return {state: 'closed', wall: ''};   // the AI said the posting is closed: not "no form"
  // Why (23 Dec 2026): the extension types the email on a sign-in page too, so a count alone made that page a "prepared" form.
  if (endedOn === 'account' || outcome && (outcome.role || role) === 'account') return {state: 'wall', wall: 'account'};   // a sign-in or sign-up page: phase 1 makes no account
  // Why (24 Dec 2026, a made-up list of jobs): the extension had said that it found no form, and the run still ended two minutes later as our own failure.
  if (!outcome && stuck?.why === 'no-form') return {state: 'no-form', wall: ''};
  if (!outcome) return panel ? {state: 'failed', wall: 'no-record'} : {state: role === 'account' ? 'wall' : 'no-form', wall: role === 'account' ? 'account' : ''};
  if (!outcome.filled) return {state: 'no-form', wall: ''};
  return {state: outcome.left === 0 ? 'prepared' : 'partial', wall: ''};
}

// Whether the page holds a check's frame or box at all, by structure: an invisible check's corner badge has one too, so this alone says nothing (`checkOn`, held-send.mjs, does). Never solved here.
export const checkFrameIn = page => page.evaluate(() => !!document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], iframe[src*="challenges.cloudflare"], [data-sitekey], .g-recaptcha, .h-captcha, .cf-turnstile')).catch(() => false);

// The app's "Apply" marks the tab with the address hash; the extension may start the fill by itself, and the person's click on Fill is the other way. Never both: a second pass only repeats the first.
async function pressFill(page, standIn, address, seconds = 25, settleMs = 3000) {
  await page.evaluate(() => { location.hash = 'jobpilotto-fill'; }).catch(() => {});
  for (let waited = 0; waited < 8 && !standIn.started(address); waited++) await wait(1000);
  if (standIn.started(address)) return true;   // it started on its own
  const ready = await page.waitForFunction(() => document.getElementById('jobadabra-review-host')?.shadowRoot?.querySelector('button'), null, {timeout: seconds * 1000}).then(() => true, () => false);
  if (!ready) return false;
  await wait(settleMs);   // the panel settles its buttons
  return page.evaluate(pattern => {
    const buttons = [...(document.getElementById('jobadabra-review-host')?.shadowRoot?.querySelectorAll('button') || [])].filter(button => !button.disabled);
    const pick = buttons.find(button => new RegExp(pattern, 'i').test((button.textContent || '').trim()));
    if (pick) pick.click();
    return !!pick;
  }, FILL_BUTTON.source).catch(() => false);
}

const hostOf = address => { try { return new URL(address).hostname; } catch { return ''; } };   // `elsewhere`: whether the fill ended on another site than the job's (yes or no in the log, 24 Dec 2026)

// Wait for the fill's record on one job's tab. -> {stopped: the owner stopped it, late: still at work after fillSeconds with nothing filled, settled: the settle wait is behind it}; never throws.
// Why (23 Dec 2026, A219, both of the owner's nights "no-record", and two employers' "no-form" the same day): the AI's answer came 13 to 45 s before the form was given up, and a pass on a
// posting reports "0 filled" while the extension is still on its way to the form or the sign-in page. So progress is counted from the last AI ask, and a record that filled nothing is judged
// only once the extension says it is idle, twice running and again after the settle wait (the 4 vCPU probe the same day: both looks fell in the gap before the form's own page was read); FILL_HANG of fillSeconds is the hang guard for a page that never stops asking.
async function waitForFill(run) {
  const spent = {waited: 0, quiet: 0, empty: 0};
  for (;;) {
    const ended = await waitForRecord(run, spent);
    if (!ended.idle) return ended;
    await wait(run.settleMs);
    if (run.standIn.outcome(run.url)?.filled || !await atWork(run)) return {settled: true};
    spent.empty += run.settleMs / 1000;
  }
}
const atWork = async ({context, standIn}) => !!standIn.asking?.() || await extensionBusy(context);
const sayStep = ({standIn, onStep}) => { const asked = standIn.answered?.() || 0; return onStep(asked ? 'answering' : 'filling', asked || null); };
// One wait of the above: until the record is there, the time is up, or an empty record and an idle extension (`idle`). `spent`: its seconds, counted on over every wait of the run.
// Why (31 Dec 2026): a posting's own empty record counted down on the form the tab had moved on to, and gave it up with its fields just typed. Another page starts the countdown again; `spent.waited` still ends a page that keeps moving.
function countFromThisPage(spent, page) { if (spent.page !== page) [spent.page, spent.empty] = [page, 0]; }

async function waitForRecord(run, spent) {
  const {standIn, url, panel, fillSeconds, at} = run;
  for (let idle = 0; panel && !standIn.outcome(url)?.filled; spent.waited++) {
    if (idle >= 2) return {idle: true};
    countFromThisPage(spent, at());
    const record = !!standIn.outcome(url) || standIn.stuck?.(url)?.why === 'no-form';   // "no form here" ends the wait like an empty record: only once the extension is idle
    if (spent.empty >= fillSeconds || spent.waited >= fillSeconds * FILL_HANG) return {late: record && !idle};   // still at work after an empty record: the run's cap, whether or not an ask is under way
    if (!record && spent.quiet >= fillSeconds) break;
    await wait(1000);
    spent.quiet = standIn.asking?.() ? 0 : spent.quiet + 1;
    if (record) { spent.empty++; idle = await atWork(run) ? 0 : idle + 1; }
    if (spent.waited % 5 === 4 && await sayStep(run)) return {stopped: true};   // every 5 s: the line moves, and a Stop is heard
  }
  return {};
}

// Why (7 Nov 2026, ts 5/7, owner: "windows unit tests are still very slow"): settleMs is the two settle waits (the panel's buttons, the record at the fill's end), 3 s each; ready-fill-line.test.js spent 3 s per form (15 s a file) on them with a stand-in that has settled already, so a test passes 0. A night never does; still so on 24 Dec 2026, when the options got `checkOn(page)`, the judge of a site's check (held-send.mjs).
// context: the night's Playwright context; standIn: createStandIn(); job: {id, url}. -> the outcome plus the tab and the fill's video ({path, bytes, secs} or null).
// record(page): starts the fill's video (Watch the fill, owner 18 Oct 2026: every form the night opens, 3 minutes at most); it stops once the outcome is read, before the tab is held.
// onStep(step, n): the live line (site src/ready-line.js STEPS); it answers true when the owner stopped this form: the fill ends at once with {stopped}, its tab closed by the caller.
export async function fillJob({context, standIn, job, fillSeconds = 120, record = page => startFillVideo(page), onStep = async () => false, settleMs = 3000, checkOn = async () => null}) {
  const started = Date.now(), page = await context.newPage();
  const recording = await Promise.resolve().then(() => record(page)).catch(() => null), video = async () => (await recording?.stop().catch(() => null)) || null;
  const stopped = async () => ({page, stopped: true, state: 'stopped', filled: 0, left: 0, humanCheck: false, ms: Date.now() - started, video: await video()});
  if (await onStep('opening')) return stopped();
  page.on?.('framenavigated', frame => { if (frame === page.mainFrame()) standIn.landed?.(job.url, frame.url(), {own: true}); });
  try { await page.goto(formUrl(job.url), {waitUntil: 'domcontentloaded', timeout: 30000}); } catch { return {page, state: 'failed', wall: 'unreachable', filled: 0, left: 0, humanCheck: false, ms: Date.now() - started, video: await video()}; }
  if (await onStep('form')) return stopped();
  const panel = await pressFill(page, standIn, job.url, undefined, settleMs);
  const waited = await waitForFill({context, standIn, url: job.url, panel, fillSeconds, onStep, settleMs, at: () => String(page.url?.() || '').split('#')[0]});
  if (waited.stopped) return stopped();
  if (await onStep('reading')) return stopped();
  if (!waited.settled) await wait(settleMs);   // the record is written once, at the fill's end; the page settles and a later pass or update may follow
  const outcome = standIn.outcome(job.url), judged = classify({outcome, panel, role: standIn.role(job.url), stuck: standIn.stuck?.(job.url) ?? null, endedOn: standIn.endedOn?.() || ''});
  const verdict = waited.late && judged.state === 'no-form' ? {state: 'failed', wall: 'timeout'} : judged;
  return {page, ...verdict, elsewhere: hostOf(page.url?.()) !== hostOf(job.url), filled: outcome?.filled || 0, left: outcome?.left || 0, open: outcome?.left ? outcome.open || [] : [], gaps: outcome?.left ? outcome.gaps || [] : [], humanCheck: await checkFrameIn(page) ? await checkOn(page) : false, ms: Date.now() - started, video: await video()};
}
