// The apply suite's restart steps: the app quits while its hidden browser holds a job (Background automation's filled form, Full automation's wait), then starts again.
// Why (30 Oct 2026, owner: "app quits mid-job" picked from the coverage sketch; then "A quit is a Stop"): only unit tests played a cut-off job. This step's first runs saw the job continued
// after the start, and Full automation press 80 s after it on the wait the quit cut off. These steps prove ordinary quit; the installer-quit fixture lives in journeys-restart-midfill.js.
// Why (18 Dec 2026, owner: "easily restorable in the final state"; "Wait at Ready"): a filled form the quit closed is reopened from its kept answers and waits at Ready for the person's Submit.
// Why (31 Oct 2026, owner, a8): move the app's test clock past the cut-off wait and read its handoff decision; the step's hang cap is the only real clock.
// Job: wait on state
import {HIDDEN_NEED, autoFormOf, backgroundOf, backgroundStateOf, closeHiddenBrowser, kitSeeder, linkRuntime, skipJob} from './background-proof.mjs';
import {hangOf, moveAppWaitClock, pollOwnedBackground, startJob, waitOn} from './apply-hold.mjs';
import {FORMS} from './forms.mjs';
import {POSTING} from './apply-fixtures.mjs';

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
  const read = async () => {
    try { return (seen.state = await backgroundOf(ctx.page, url)); } catch (error) { seen.state = `backgroundOf(${url}) failed: ${error.message}`; return null; }
  };
  const last = await waitOn(ctx, seen, read, record => record?.state === 'ready_for_review' || record?.state === 'needs_user_handoff');
  if (last.state !== 'ready_for_review') throw new Error(`after the start the reopened form was handed to you as "${last.reason}" instead of waiting at Ready`);
  if (!last.restored || last.mode !== 'fill') throw new Error(`the ready job is not the reopened one waiting for your Submit (restored ${!!last.restored}, mode ${last.mode})`);
  return last;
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
      if (ctx.forms.posts.length !== posted) throw new Error(`after the start the form was posted ${ctx.forms.posts.length - posted} time(s)`);
    } finally { await skipJob(ctx.page, form); await closeHiddenBrowser(ctx.profile); }   // the reopened job stays eligible; the next proof's Start would take it (skipJob)
  }, {safety: true, needs, hangError: hangOf(ctx, filled)});

  await ctx.run('the app quits in Full automation\'s wait: after it starts again the form is reopened filled and waits at Ready, and nothing is pressed when the old wait runs out', async () => {
    const unlinked = linkRuntime(ctx.profile);
    if (unlinked) throw new Error(unlinked);
    try {
      const posted = await holdJob(ctx, {form: autoForm, seed, mode: 'auto', waitMin: 1, held: 'waiting_to_submit', seen: waiting});
      const {dueAt} = await backgroundOf(ctx.page, autoForm.url);
      await ctx.relaunch();
      await reopenedAtReady(ctx, autoForm.url, waiting);
      // Why (31 Oct 2026, owner, a8): a moved clock, not a real wait: past the due time the quit cut off, then the poll the alarm would run.
      await ctx.app.evaluate(moveAppWaitClock, {module: new URL('../../lib/background-apply-clock.js', import.meta.url).href, dueAt});
      await pollOwnedBackground(ctx.profile);
      if (ctx.forms.posts.length !== posted) throw new Error(`after the start the app pressed Submit ${ctx.forms.posts.length - posted} time(s) on a wait the quit cut off`);
      if ((await backgroundStateOf(ctx.page, autoForm.url)) !== 'ready_for_review') throw new Error('after the old wait ran out the job no longer waited at Ready for your Submit');
    } finally { await skipJob(ctx.page, autoForm); await closeHiddenBrowser(ctx.profile); }
  }, {safety: true, needs, hangError: hangOf(ctx, waiting)});
}
