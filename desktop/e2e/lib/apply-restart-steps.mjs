// The apply suite's restart steps: the app quits while its hidden browser holds a job (Background automation's filled form, Full automation's wait), then starts again.
// Why (30 Oct 2026, owner: "app quits mid-job" picked from the coverage sketch; then "A quit is a Stop"): only unit tests played a cut-off job. This step's first runs saw the job continued
// after the start, and Full automation press 80 s after it on the wait the quit cut off. These steps prove ordinary quit; the installer-quit fixture lives in journeys-restart-midfill.js.
// Why (18 Dec 2026, owner: "easily restorable in the final state"; "Wait at Ready"): a filled form the quit closed is reopened from its kept answers and waits at Ready for the person's Submit.
// Why (31 Oct 2026, owner, a8): move the app's test clock past the cut-off wait and read its handoff decision; the step's hang cap is the only real clock.
// Job: wait on state
/* global document, window */
import {HIDDEN_NEED, autoFormOf, backgroundOf, closeHiddenBrowser, evaluateOn, hiddenTargets, kitSeeder, linkRuntime, openSessionCard, sessionOf, skipJob, withBotCheckJudge} from './background-proof.mjs';
import {hangOf, moveAppWaitClock, pollOwnedBackground, startJob, waitOn} from './apply-hold.mjs';
import {FORMS} from './forms.mjs';
import {POSTING} from './apply-fixtures.mjs';
import {messages as nextStepPage} from '../../i18n/catalogs/pages/next-step.js';

const stepWords = nextStepPage.en;

/** Reads the job's background state into `seen.state`, so a timeout says what was last seen; a failed read says which call failed. */
const stateReader = (ctx, url, seen) => async () => {
  try { return (seen.state = await backgroundOf(ctx.page, url)); } catch (error) { seen.state = `backgroundOf(${url}) failed: ${error.message}`; return null; }
};

/** Starts one fixture job in `mode` (fill or auto, wait `waitMin`) and waits for the state the app holds it in. -> the posts count before the quit. */
async function holdJob(ctx, {form, seed, mode, waitMin, held, seen}) {
  const {page, forms} = ctx;
  await startJob(ctx, {form, seed, mode, waitMin});
  seen.what = `the job never reached ${held}`;
  await waitOn(ctx, seen, async () => (seen.state = await backgroundOf(page, form.url)), record => record?.state === held && (held !== 'waiting_to_submit' || record.waitDecision?.reason === 'waiting'));
  return forms.posts.length;
}

/**
 * After the start: waits until the job of `url` the quit cut off is reopened from its kept form (lib/kept-forms.js) and judged ready again, as Background: it waits for the person's
 * Submit (owner, 18 Dec 2026: "Wait at Ready", also for Full automation). -> its background record.
 */
async function reopenedAtReady(ctx, url, seen) {
  seen.what = 'after the start the filled form the quit closed was not reopened and ready again';
  // The window reloads after the start: a read that finds no page yet is named in the step's last state, and the wait reads again.
  const read = stateReader(ctx, url, seen);
  const last = await waitOn(ctx, seen, read, record => (record?.state === 'ready_for_review' && record.restored) || record?.state === 'needs_user_handoff');   // the row still says Ready from before the quit until the start has read it
  if (last.state !== 'ready_for_review') throw new Error(`after the start the reopened form was handed to you as "${last.reason}" instead of waiting at Ready`);
  if (!last.restored || last.mode !== 'fill') throw new Error(`the ready job is not the reopened one waiting for your Submit (restored ${!!last.restored}, mode ${last.mode})`);
  return last;
}

/** The hidden page whose address holds `marker`, and the answers it shows ({name: value}). */
const hiddenPage = async (ctx, marker) => (await hiddenTargets(ctx.profile).catch(() => [])).find(item => item.type === 'page' && item.url.includes(marker));
const answersOn = async (ctx, marker) => JSON.parse(await evaluateOn((await hiddenPage(ctx, marker)).webSocketDebuggerUrl, "JSON.stringify(Object.fromEntries([...document.querySelectorAll('input:not([type=file]):not([type=hidden]),textarea,select')].map(item => [item.name || item.id, item.type === 'checkbox' ? item.checked : item.value])))", {strict: true}));

/**
 * The app starts again and the person presses Continue at once, while the start is itself bringing the form back: the same application, the same answers, still one.
 * Why (A91, seen live by the owner, 21 Dec 2026, 0.9.84): that press ended the run and opened an empty form, 8 of 8 answers back to 0. The window's own call, as the button is there for moments only.
 */
async function continueWhileReopening(ctx, url, seen) {
  const marker = 'restart=fill', before = await answersOn(ctx, marker), session = await sessionOf(ctx.page, url);
  if (!Object.values(before).some(value => value && value !== true)) throw new Error(`the form holds no answer to bring back: ${JSON.stringify(before)}`);
  await ctx.relaunch();
  const began = Date.now();
  const pressed = await ctx.page.evaluate(id => window.pilot.sessionFillAgain(id), session), answeredMs = Date.now() - began;
  seen.what = `Continue answered ${JSON.stringify({ok: pressed?.ok, how: pressed?.how, error: pressed?.error})} and the form never came back to Ready`;
  if (pressed?.how === 'fresh' || (pressed?.sessions || []).some(id => id !== session)) throw new Error(`Continue started another application: ${JSON.stringify(pressed)}`);
  await reopenedAtReady(ctx, url, seen);
  console.log(`  Continue right after the start: answered in ${answeredMs} ms (${pressed?.how || pressed?.error || 'busy'}), ready ${Date.now() - began} ms after the press`);
  if (await sessionOf(ctx.page, url) !== session) throw new Error('the form at Ready is another application');
  const after = await answersOn(ctx, marker);
  if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(`the reopened form does not hold the same answers: ${JSON.stringify({before, after})}`);
}

/** Runs the restart steps; takes the harness context and the suite's fixture job addresses `urls` (removed first, so the one job Start picks is this step's). */
export async function runRestartSteps(ctx, {urls}) {
  // Why (1 Nov 2026, a8; main run 41312448297 after #2813 re-cut the slices): on the submitter's own address this step followed "The hidden browser fills a form … becomes Applied" in one app,
  // whose held write (lib/view-cache.js, 10 min) kept the re-created job Applied, so Start found no kit. Each hidden-browser step has its own address, as ?check=, ?stop=, ?queue= do.
  const form = {...FORMS.submitter, url: `${FORMS.submitter.url}?restart=fill`};
  const autoForm = autoFormOf(FORMS.submitter, '?restart=1'), seed = kitSeeder(ctx, urls, POSTING), needs = [...ctx.needs, HIDDEN_NEED];
  const filled = {what: '', state: ''}, waiting = {what: '', state: ''};
  await ctx.run('the app quits while Background automation holds a filled form: after it starts again the form is reopened filled and waits at Ready, and nothing is posted', async () => {
    const unlinked = linkRuntime(ctx.profile);
    if (unlinked) throw new Error(unlinked);
    try {
      const posted = await holdJob(ctx, {form, seed, mode: 'fill', held: 'ready_for_review', seen: filled});
      await ctx.relaunch();
      await reopenedAtReady(ctx, form.url, filled);
      await continueWhileReopening(ctx, form.url, filled);
      if (ctx.forms.posts.length !== posted) throw new Error(`after the start the form was posted ${ctx.forms.posts.length - posted} time(s)`);
    } finally { await skipJob(ctx.page, form); await closeHiddenBrowser(ctx.profile); }   // the reopened job stays eligible; the next proof's Start would take it (skipJob)
  }, {safety: true, needs, hangError: hangOf(ctx, filled)});

  // Owner, 19 Dec 2026: "Yes, always continue (Recommended)": it goes on in its own mode with its own confirmation, and the whole wait starts again, so the person can still stop it.
  await ctx.run('the app quits in Full automation\'s wait: after it starts again the form is reopened filled with a whole new wait, and nothing is pressed when the old wait runs out', async () => {
    const unlinked = linkRuntime(ctx.profile);
    if (unlinked) throw new Error(unlinked);
    try {
      const posted = await holdJob(ctx, {form: autoForm, seed, mode: 'auto', waitMin: 10, held: 'waiting_to_submit', seen: waiting});
      const {dueAt} = await backgroundOf(ctx.page, autoForm.url);
      await ctx.relaunch();
      waiting.what = 'after the start the form the quit closed never waited its whole time again';
      const again = await waitOn(ctx, waiting, stateReader(ctx, autoForm.url, waiting), record => record?.state === 'needs_user_handoff' || (record?.state === 'waiting_to_submit' && record.dueAt > dueAt));
      if (again.state !== 'waiting_to_submit' || again.mode !== 'auto') throw new Error(`after the start the job is ${again.mode}/${again.state} (${again.reason || 'no reason'}), not counting down in Full automation`);
      // Why (31 Oct 2026, owner, a8): a moved clock, not a real wait: past the due time the quit cut off, then the poll the alarm would run.
      await ctx.app.evaluate(moveAppWaitClock, {module: new URL('../../lib/background-apply-clock.js', import.meta.url).href, dueAt});
      await pollOwnedBackground(ctx.profile);
      if (ctx.forms.posts.length !== posted) throw new Error(`after the start the app pressed Submit ${ctx.forms.posts.length - posted} time(s) on a wait the quit cut off`);
    } finally { await skipJob(ctx.page, autoForm); await closeHiddenBrowser(ctx.profile); }
  }, {safety: true, needs, hangError: hangOf(ctx, waiting)});

  // Owner, 24 Dec 2026 (A136 changed, asked with choices: "Yes, once by itself"; before, coordinator 27, 20 Dec: nothing visits a site that asked "are you human?" with nobody there): after a restart the app fills such a
  // form again once, in Background, from its kept answers; the check that stands again is the person's, a later start opens nothing, and their press brings the form back with its answers. The check is never ticked by the app.
  const checkForm = autoFormOf(FORMS.submitter, '?check=restart'), check = {what: '', state: ''};
  await ctx.run('the app quits on a form stopped at a bot check: after it starts again the app fills it once by itself to the check, a second start opens nothing, Continue brings the same form back with its answers, and nothing is sent', async () => {
    const unlinked = linkRuntime(ctx.profile);
    if (unlinked) throw new Error(unlinked);
    const atCheck = stateReader(ctx, checkForm.url, check), stopped = record => /^captcha_/.test(record?.reason || '');
    const page = () => hiddenPage(ctx, 'check=restart'), answers = () => answersOn(ctx, 'check=restart');
    try {
      const posted = ctx.forms.posts.length;
      await startJob(ctx, {form: checkForm, seed, mode: 'auto', waitMin: 0, canned: withBotCheckJudge(ctx.proxy.canned(), 'Submit Application')});
      check.what = 'the hidden browser never handed the bot check to the person';
      await waitOn(ctx, check, atCheck, stopped);
      const before = await answers(), session = await sessionOf(ctx.page, checkForm.url);
      if (!Object.values(before).some(value => value && value !== true)) throw new Error(`the form at the check holds no answer to bring back: ${JSON.stringify(before)}`);
      await ctx.relaunch();
      // The drawer is open on it while the app refills (24 Dec 2026, #5408's red: the drawer's own look for the check made the form the person's, review_requested, and ended the refill).
      await openSessionCard(ctx.page, checkForm);
      check.what = 'after the start the form at the check was not filled again to its check by itself';
      await waitOn(ctx, check, atCheck, record => stopped(record) && record.restored && !record.pressed);
      // The same open drawer then shows the check's own page by itself, with no press (about 0.3 s after the hand-over on this Mac).
      check.what = 'the open drawer did not show the check\'s page after the refill stopped at it';
      await waitOn(ctx, check, () => ctx.page.evaluate(() => { const img = document.querySelector('.live-img'); return !!img?.complete && img.naturalWidth > 0; }), Boolean);
      const refilled = await answers();
      if (JSON.stringify(refilled) !== JSON.stringify(before)) throw new Error(`the form filled again by itself does not hold the same answers: ${JSON.stringify({before, refilled})}`);
      if (check.state.mode !== 'fill' || refilled.robot !== false || ctx.forms.posts.length !== posted) throw new Error(`the one refill was not a Background fill that stops at the check: ${JSON.stringify({state: check.state, robot: refilled.robot, posts: ctx.forms.posts.length - posted})}`);
      await ctx.relaunch();   // a second start: the one try is used up
      await openSessionCard(ctx.page, checkForm);
      const word = stepWords.buttonContinue, again = ctx.page.getByRole('dialog').getByRole('button', {name: word, exact: true});
      check.what = `the form at the check offered no ${word} after the second start`;
      await waitOn(ctx, check, () => again.isVisible().catch(() => false), Boolean);
      if (!stopped(await atCheck()) || await page()) throw new Error(`after the second start the form at the check was opened with nobody there: ${JSON.stringify(check.state)}`);
      await again.click();
      check.what = 'the pressed form never came back to its check';
      await waitOn(ctx, check, atCheck, record => stopped(record) && record.restored && record.pressed);
      const after = await answers();
      if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(`the reopened form does not hold the same answers: ${JSON.stringify({before, after})}`);
      if (check.state.mode !== 'fill' || await sessionOf(ctx.page, checkForm.url) !== session) throw new Error(`the reopened form is not the same one in Background: ${JSON.stringify(check.state)}`);
      if (after.robot !== false) throw new Error('the check was ticked by the app');
      if (ctx.forms.posts.length !== posted) throw new Error(`the form was posted ${ctx.forms.posts.length - posted} time(s)`);
    } finally { await skipJob(ctx.page, checkForm); await closeHiddenBrowser(ctx.profile); }
  }, {safety: true, needs, hangError: hangOf(ctx, check)});
}
