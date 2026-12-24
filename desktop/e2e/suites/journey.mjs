// The application journey, start to Sent (spec docs/superpowers/specs/2026-12-19-apply-journey-finish-line.md): yesterday's application with one question left, finished in
// Background and in Full automation, live and after a relaunch, on the journey's practice forms (lib/journey-forms.mjs: never an employer, never the person's app or data).
// Never a PR check or the beta gate (owner, 18 Dec 2026: "Let's add it to master CI or scheduled workflows... or manually CI/local jobs"): apply-journey.yml after merges, nightly and by hand.
// A step with a known finding carries its expectedRed mark ({finding, pr}): its red does not fail the job, and its pass fails until the PR that turns it on removes the mark.
// Job: prove the apply journey
/* global window */
import {JOURNEY_JOBS, SALARY, journeyJobs} from '../lib/journey-forms.mjs';
import {addKitJob, removeJobsByUrl, stageOf} from '../lib/seed-data.mjs';
import {ensureSetUp} from '../lib/seed.mjs';
import {installApplyAnswers} from '../lib/apply-answers.mjs';
import {CONTACT, POSTING} from '../lib/apply-fixtures.mjs';
import {HIDDEN_NEED, backgroundOf, backgroundStateOf, closeHiddenBrowser, evaluateOn, hiddenTargets, linkRuntime, openSessionCard, sessionOf, withFormJudge} from '../lib/background-proof.mjs';
import {advancePastDue, startJob} from '../lib/apply-hold.mjs';
import {messages as nextStepPage} from '../../i18n/catalogs/pages/next-step.js';
import {messages as pagesApplying} from '../../i18n/catalogs/pages/applying-page.js';
import {applyingCounts, applyingRow, changedBesides, hiddenForm, journeyReport, until, watchCounts} from '../lib/journey-steps.mjs';

export const name = 'journey';
export const cadence = 'manual';   // never chosen by a push or a schedule of the main e2e: its own workflow names it (apply-journey.yml)
export const offlineAi = true;
export const realAi = false;
export const browser = true;   // the fixture forms server and its host map: the hidden browser reaches the practice forms only, never a real site
export const engine = 'api';   // the form's questions are answered by the AI stand-in, which needs the API engine
export const keepGoing = true;
export const minutes = 25;
export const aggregateBudget = false;   // each step waits on its own state for as long as the run allows; the workflow's step limit ends a hung run
export const store = 'sqlite';

const AMOUNT = '85000';   // the fictional applicant's salary, typed by the test as the person
const MODES = [{mode: 'fill', label: 'Background', relaunch: false}, {mode: 'auto', label: 'Full automation', relaunch: true}];
const HANDED = /^(needs_user_handoff|manual_submit_required|ready_for_review|waiting_to_submit)$/;
const stepWords = nextStepPage.en;
const kitOf = (form, extra = []) => ({answers: [...form.kit, ...extra], cover_letter: '', check_before_sending: [], eligible: true});

/** The first Sent opens "Your first application is in" with Connect Gmail, whenever its receipt lands: the person says Not now, as nothing here reads mail (it covered the next step's click, 20 Dec 2026). */
const sayNotNow = ctx => ctx.page.addLocatorHandler(ctx.page.getByRole('dialog').getByRole('button', {name: 'Not now'}), button => button.click());
/** The person quits and opens the app again: a new window, so Not now is said there too (21 Dec 2026: Full automation run alone sent its first job after a relaunch, and the pop-up took the next click). */
async function quitAndReopen(ctx) {
  await ctx.relaunch({}, null, {how: 'quit'});
  await sayNotNow(ctx);
}

/**
 * Plays the application journey in Background, then in Full automation, on the suite's own practice forms (ctx.forms, lib/journey-forms.mjs) with the stand-in AI.
 * Takes the harness context; returns nothing; each step records its own result (a known finding as expected red) and a refusal in setup stops the suite.
 */
export async function run(ctx) {
  const report = journeyReport(), urls = JOURNEY_JOBS.map(form => form.url);
  await ensureSetUp(ctx);
  await sayNotNow(ctx);
  await ctx.run('journey: the app has an applicant with a CV and the practice jobs', async () => {
    if (!ctx.forms?.journeyPosts) throw new Error('no practice forms server: the hidden browser would reach real sites (export const browser = true)');
    await ctx.page.evaluate(contact => window.pilot.saveContact(contact), CONTACT);
    await removeJobsByUrl(ctx, urls);
    installApplyAnswers(ctx);
    ctx.proxy.setCanned(withFormJudge(ctx.proxy.canned(), 'Submit Application'));
    const unlinked = linkRuntime(ctx.profile);
    if (unlinked) throw new Error(unlinked);
  }, {needs: [...ctx.needs, HIDDEN_NEED], critical: true});

  // Why (Codex on #4956): the report is written however the steps end, a quiet stop included, so the measurements taken before it are kept.
  try { for (const {mode, label, relaunch} of MODES) await journeyOf(ctx, report, {mode, label, relaunch}); } finally { report.write(ctx.ARTIFACTS); }
}

/** One mode's journey: yesterday's application (the first job), the second job at the same employer, then the job whose Submit gets no receipt. */
async function journeyOf(ctx, report, {mode, label, relaunch}) {
  const {first, second, silent, handed, refill} = journeyJobs(mode);
  const state = {};
  // Why (owner, 19 Dec 2026, asked via AskUserQuestion: "Yes, always continue (Recommended)", replacing "a quit the person makes stays a Stop"): the person's "Quit anyway" leaves the job in its
  // own mode, so the Full automation journey's job comes back as Full automation after the relaunch, waits its own wait again from its new Ready, and sends once (lib/background-continue.js).
  const sendsAs = mode, WAIT_MIN = 5;   // the first job's own wait before an automatic Submit (Full automation; Background has none)
  const written = {name: 'the salary written into the form by the step before', get value() { return !!state.written; }};   // read when each later step starts
  const step = async (title, body, options = {}) => {
    const row = {mode: label, step: title, ms: {}, clicks: 0};
    // Why (Codex on #4956): a step that stops the suite (a quiet stop: lib/runner.mjs suspendedStop) throws out of ctx.run; its row is added before the stop goes on.
    try { await ctx.run(`journey ${label}: ${title}`, () => body(row), options); } finally {
      const result = ctx.runner.results.at(-1);
      report.add({...row, outcome: result?.name === `journey ${label}: ${title}` ? result.status : 'not run', ...(result?.finding ? {finding: result.finding, pr: result.pr} : {})});
    }
  };

  await step('Start fills the CV and the five answers and leaves only the salary', async row => {
    await removeJobsByUrl(ctx, JOURNEY_JOBS.map(form => form.url));   // an earlier mode's jobs: Start takes the first job it finds
    const began = Date.now();
    await startJob(ctx, {form: first, mode, waitMin: WAIT_MIN, seed: form => addKitJob(ctx, {title: form.title, company: form.company, url: form.url, kit: kitOf(form), description: POSTING})});
    await until('the first job never got its application', () => sessionOf(ctx.page, first.url));
    // The second job at the same employer, listed once the first has started (Start takes the first job it finds): the leak check's job, never started here.
    await addKitJob(ctx, {title: second.title, company: second.company, url: second.url, kit: kitOf(second), description: POSTING});
    await until('the application never stopped for the person', () => backgroundStateOf(ctx.page, first.url), value => HANDED.test(value || ''));
    row.ms.handed = Date.now() - began;
    const {value: values} = await until('the hidden form never showed the five answers and the CV', () => hiddenForm(ctx.profile, first.url), values => first.kit.every(item => values[item.field]) && values.resume === '(file)');
    if (values[SALARY.field]) throw new Error('the salary nobody gave was filled with a guess');
    state.values = values;
    state.answers = await ctx.page.evaluate(() => window.pilot.standardAnswers());
    state.secondKit = (await ctx.data('applications', 'get', {url: second.url}))?.kit || null;
  }, {needs: ctx.needs});

  const answerRow = async row => {
    await ctx.page.getByRole('button', {name: 'Applying'}).first().click();
    row.clicks++;
    await watchCounts(ctx.page);
    // Why (main run 51365534237, 23 Dec 2026): after a relaunch the row says "Reopening…" while the app puts the saved form back; that is its own work, so the row is judged once it is over.
    const {value: seen} = await until('the Applying page never listed the job with its form back', () => applyingRow(ctx.page, first), found => !!found && found.mark !== 'Reopening…');
    if (!seen.text.includes(first.company)) throw new Error(`the row does not name ${first.company}: "${seen.text}"`);
    // Why-changed: the row named the question itself — owner, 23 Dec 2026, "yes" to the pictures of #5325: the row shows the count; the question is in its tooltip and in the button's name.
    if (seen.mark !== '1 question') throw new Error(`the row's mark does not say "1 question": "${seen.mark}" ("${seen.text}")`);
    if (!seen.tip.includes(SALARY.question)) throw new Error(`the mark's tooltip does not name "${SALARY.question}": "${seen.tip}"`);
    if (!(seen.buttons.length === 1 && /^answer\b/i.test(seen.buttons[0]) && seen.buttons[0].includes(first.title) && seen.buttons[0].includes(SALARY.question))) throw new Error(`the row's one action is not "Answer: ${first.title}, ${SALARY.question}": [${seen.buttons.join(', ')}]`);
    if (seen.menus !== 1) throw new Error(`the row has ${seen.menus} ⋯ menus, not one`);
  };
  await step('Applying shows the employer, the role, the salary question and one action "Answer salary"', answerRow, {needs: ctx.needs});

  if (relaunch) await step('after a relaunch the held application still offers its salary question', async row => {
    await closeHiddenBrowser(ctx.profile);
    state.quitAt = Date.now();   // the wait before Submit runs from a Ready after this, never from one before the quit
    await quitAndReopen(ctx);
    state.posted = ctx.forms.journeyPosts.length;
    await until('the held application was gone after the relaunch', () => backgroundStateOf(ctx.page, first.url), value => HANDED.test(value || ''));
    const back = await backgroundOf(ctx.page, first.url);
    if (back?.mode !== sendsAs) throw new Error(`after the person's quit the job came back in ${back?.mode}, not its own ${sendsAs}`);
    await answerRow(row);
  }, {needs: ctx.needs});

  await step('one press opens the salary box ready to type, with the five answers, the CV and the details kept', async row => {
    const answer = ctx.page.getByRole('button', {name: /answer.*salary/i});
    if (!(await answer.count())) throw new Error('there is no "Answer salary" to press');   // said at once, never a click's own timeout
    const began = Date.now();
    await answer.first().click();
    row.clicks++;
    const box = ctx.page.getByLabel(SALARY.question, {exact: true});   // by its label: a number question has a number box, which is no "textbox" (#5041)
    await until('the salary box never became ready to type', () => box.isEditable().catch(() => false));
    row.ms.editable = Date.now() - began;
    const changed = changedBesides(state.values, await hiddenForm(ctx.profile, first.url), SALARY.field);
    if (changed.length) throw new Error(`the press changed what was already filled: ${changed.join(', ')}`);
  }, {needs: ctx.needs});

  await step('the amount and "Use" write one field, settle at once and touch nothing else', async row => {
    state.needed = (await until('the Applying counts never arrived', () => applyingCounts(ctx.page), Boolean)).value.needs;
    await openSessionCard(ctx.page, first);
    const line = ctx.page.getByRole('listitem').filter({hasText: SALARY.question}).filter({has: ctx.page.getByLabel(SALARY.question, {exact: true})});   // the asked question, not Before you submit's list of empty fields
    await line.getByLabel(SALARY.question, {exact: true}).fill(AMOUNT);
    const use = line.getByRole('button', {name: 'Use'});
    // Each asked question has its own Use (asked-list.js); a drawer without one is the retest's A01 again, said at once.
    if (!(await use.count())) throw new Error(`the salary has no "Use" of its own; the drawer offers: ${(await ctx.page.getByRole('button').allTextContents()).filter(text => /continue|use|fill/i.test(text)).join(', ')}`);
    const began = Date.now();
    await use.click();
    row.clicks += 2;
    await until('the press was not acknowledged', () => use.isDisabled().catch(() => true));
    row.ms.acknowledged = Date.now() - began;
    const {value: after} = await until('the form never held the amount', () => hiddenForm(ctx.profile, first.url), values => values[SALARY.field] === AMOUNT);
    // #5147 (owner: no pop-up): the app no longer asks whether to keep the answer; it keeps it by its own verdict (desktop/lib/answer-keeping.js), so nothing is asked and the row settles at once.
    // Settled: the line says it is filled, or the drawer no longer asks it (a quick check already moved the form to Ready, whose card says nothing is left to answer).
    // One read of the row: it may leave between a count and a text read, and textContent then waits 30 s for a row that is rightly gone (main run 51018088820).
    await until('the row never settled after the form held the amount', async () => { const [text] = await line.allTextContents(); return text === undefined || /filled/i.test(text); });
    row.ms.validated = Date.now() - began;
    // Read after the row settled, so a question drawn late would be on screen by now (Claude review on #5190).
    if (await ctx.page.getByRole('button', {name: 'Only this application'}).count()) throw new Error('the app asked whether to keep the answer, which it no longer does');
    const changed = changedBesides(state.values, after, SALARY.field);
    if (changed.length) throw new Error(`"Use" refilled other fields: ${changed.join(', ')}`);
    if (JSON.stringify(await ctx.page.evaluate(() => window.pilot.standardAnswers())) !== JSON.stringify(state.answers)) throw new Error('"Use" changed the saved answers');
    if (await sessionOf(ctx.page, second.url)) throw new Error('the second job at the same employer was started');
    if (JSON.stringify((await ctx.data('applications', 'get', {url: second.url}))?.kit || null) !== JSON.stringify(state.secondKit)) throw new Error('the second job\'s answers changed');
    state.written = true;
  }, {needs: ctx.needs});

  await step('the drawer, the row and the counts agree without a reload', async () => {
    const ready = sendsAs === 'auto' ? 'waiting_to_submit' : 'ready_for_review';
    await until(`the application never became ${ready}`, () => backgroundStateOf(ctx.page, first.url), value => value === ready);
    // Spec step 4: the row has left Needs you. A ready form's row is under Ready to send (#ready-groups), which applyingRow does not read, so not listed there counts as moved.
    // Read with the state: in Full automation a row that leaves only because the countdown ran out has not agreed (fa's run, 19 Dec 2026: green after 315 s).
    const moved = await until('the row still says the job needs the person', async () => ({row: await applyingRow(ctx.page, first), state: await backgroundStateOf(ctx.page, first.url)}),
      seen => seen.state !== ready || !seen.row || seen.row.list !== 'needs');
    if (moved.value.state !== ready) throw new Error(`the row said "needs you" until the application left ${ready} (now ${moved.value.state})`);
    // The other mode's jobs with no receipt still need the person, so the number is compared with the one before the answer: this job, and only this job, left it.
    await until(`the count never dropped by one from ${state.needed}`, () => applyingCounts(ctx.page), counts => counts?.needs === state.needed - 1);
  }, {needs: [...ctx.needs, written]});

  await step('Send goes Ready → Sending… → Sent on the employer\'s receipt', async row => {
    const posted = ctx.forms.journeyPosts.length, began = Date.now();
    if (relaunch && posted !== state.posted) throw new Error(`the app sent ${posted - state.posted} application(s) after the person's quit, before the form was answered and judged again`);
    if (relaunch && sendsAs === 'auto') {   // its own wait runs in full after the quit (the step before waited for waiting_to_submit)
      const due = await backgroundOf(ctx.page, first.url);
      if (!due?.readyAt) throw new Error(`the job has no Ready after the relaunch: ${JSON.stringify(due?.state)}`);
      const dueAt = due.dueAt - (due.waitClockOffset || 0);   // the app's clock, which a test may move (lib/background-apply-controller.js cache), read as this machine's
      if (!(dueAt >= state.quitAt + WAIT_MIN * 60000)) throw new Error(`the Submit was due ${Math.round((state.quitAt + WAIT_MIN * 60000 - dueAt) / 1000)} s before ${WAIT_MIN} min had passed since the quit`);
    }
    await send(ctx, first, sendsAs);
    row.clicks += sendsAs === 'fill' ? 1 : 0;
    await until('the job never became Applied', () => stageOf(ctx, first.url), stage => stage === 'Applied');
    row.ms.sent = Date.now() - began;
    const sent = ctx.forms.journeyPosts.slice(posted);
    if (sent.length !== 1) throw new Error(`expected one Submit, the employer saw ${sent.length}`);
    if (sent[0].salary !== AMOUNT || sent[0].filled.length !== 11) throw new Error(`the sent form carried ${sent[0].filled.length} of 11 fields, salary ${sent[0].salary ? 'given' : 'empty'}`);
    await closeHiddenBrowser(ctx.profile);
  }, {needs: [...ctx.needs, written], safety: true});

  // The clean order: the form is ready, Send presses, the page gives no receipt.
  await noReceiptSteps(ctx, step, state, {label: 'with no receipt', form: silent, mode, mark: {},
    start: async () => {
      await closeHiddenBrowser(ctx.profile);
      await removeJobsByUrl(ctx, [first.url, second.url]);   // their steps are over; Start takes the first job it finds
      await startJob(ctx, {form: silent, mode, waitMin: 5, seed: form => addKitJob(ctx, {title: form.title, company: form.company, url: form.url, kit: kitOf(form, [{field: SALARY.field, question: SALARY.question, answer: AMOUNT, needs_review: false, declares: 'none'}]), description: POSTING})});
      await until('the application never became ready to send', () => backgroundStateOf(ctx.page, silent.url), value => /^(ready_for_review|waiting_to_submit)$/.test(value || ''));
      await send(ctx, silent, mode, {restarts: 0});   // it got no answer, so its wait before Submit never starts again (#4976)
      return mode === 'fill' ? 1 : 0;
    }});
  // A13's order (the owner's 9fin case, 19 Dec 2026): the form check hands the job back first, the person finishes it in the page and presses Send, no receipt comes.
  await noReceiptSteps(ctx, step, state, {label: 'handed back first, with no receipt', form: handed, mode, mark: {},
    start: async () => {
      await closeHiddenBrowser(ctx.profile);
      await removeJobsByUrl(ctx, [silent.url]);   // its steps are over; Start takes the first job it finds
      await startJob(ctx, {form: handed, mode, waitMin: 5, seed: form => addKitJob(ctx, {title: form.title, company: form.company, url: form.url, kit: kitOf(form), description: POSTING})});
      await until('the form check never handed the job back', () => backgroundOf(ctx.page, handed.url), held => held?.state === 'needs_user_handoff');
      await personSends(ctx, handed);
      return 2;
    }});
  await refillStep(ctx, step, {form: refill, mode, before: handed});
}

/**
 * Fill it again on a closed form (owner's live test on 0.9.72, via coordinator 27, 19 Dec 2026): the press says so at once, the job is filled again in its own mode with no "already has an
 * application session", Applying's tab follows the open job (A126), and nothing is sent. The dead-end reasons themselves are unit tests (test/unit/main/fill-again.test.js): a run cannot make them on demand.
 */
async function refillStep(ctx, step, {form, mode, before}) {
  await step('Fill it again on a closed form keeps its mode, says so at once and follows the job to its tab', async row => {
    await closeHiddenBrowser(ctx.profile);
    await removeJobsByUrl(ctx, [before.url]);   // its steps are over; Start takes the first job it finds
    const posted = ctx.forms.journeyPosts.length;
    // A 5-minute wait in Full automation, its clock never moved: the refilled job waits before any press, and the hidden browser is closed again at the end.
    await startJob(ctx, {form, mode, waitMin: 5, seed: job => addKitJob(ctx, {title: job.title, company: job.company, url: job.url, kit: kitOf(job, [{field: SALARY.field, question: SALARY.question, answer: AMOUNT, needs_review: false, declares: 'none'}]), description: POSTING})});
    await until('the form never became ready', () => backgroundStateOf(ctx.page, form.url), value => /^(ready_for_review|waiting_to_submit)$/.test(value || ''));
    // The person's Stop, then a relaunch: a stopped form is not reopened by itself (lib/kept-forms.js), so its page is gone and Applying offers Continue.
    const stopped = await ctx.page.evaluate(id => window.pilot.liveStop(id), await sessionOf(ctx.page, form.url));   // the live view's Stop (lib/live-view-handlers.js)
    if (!stopped?.ok) throw new Error(`the app refused the person's Stop on the filled form: ${JSON.stringify(stopped)}`);
    await until('the Stop never handed the form over', () => backgroundOf(ctx.page, form.url), held => held?.reason === 'stopped');
    await quitAndReopen(ctx);   // the person's quit saves the session list; a crash right after the Stop would lose it, and the card would still call the form Ready
    const old = await sessionOf(ctx.page, form.url);
    await openSessionCard(ctx.page, form);
    const word = stepWords.buttonContinue;   // the drawer's one button, whether a copy was kept or not (renderer/live-card.js)
    const again = ctx.page.getByRole('dialog').getByRole('button', {name: word, exact: true});
    await until(`the closed form's drawer never offered ${word}`, () => again.isVisible(), Boolean);
    const tab = async () => (await ctx.page.getByRole('tab', {selected: true}).first().textContent())?.replace(/\s*\d+\s*$/, '').trim() || '';   // its name without the count, which the refill changes
    const tabBefore = await tab();
    const closedTitle = (await ctx.page.locator('#ss-next-title').textContent()).trim();
    await again.click(); row.clicks++;
    row.ms.feedback = (await until('the press said nothing', () => ctx.page.locator('#ss-next-title').textContent(), title => !!title && title.trim() !== closedTitle)).ms;   // the drawer says it opens from the press on (renderer/reopening.js)
    // Why (#4977, owner, 20 Dec 2026, via coordinator 27: "We should only continue from that state if possible"): the press goes on in the same session, so its Stop ending is what must go, not its id.
    const {ms} = await until('the stopped job was never filled again', () => backgroundOf(ctx.page, form.url), seen => !!seen && seen.reason !== 'stopped');
    row.ms.answer = ms;
    const now = await sessionOf(ctx.page, form.url);
    if (now !== old) throw new Error(`Fill it again started another session (${now}) and lost what ${old} held`);
    if (await ctx.page.getByText(/already has an application session/).count()) throw new Error('Fill it again answered "This job already has an application session"');
    const held = await backgroundOf(ctx.page, form.url);
    if (held?.mode !== mode) throw new Error(`the job was filled again in ${held?.mode}, not its own ${mode}`);
    // A126 (owner, 22 Dec 2026: "If we opened a session in the drawer, we should follow that session", #5150): the tab follows the open job to its new stage, so the selected tab is the one that lists the job.
    const after = await tab();
    await until(`Applying stayed on "${after}", which does not list the open job (it was on "${tabBefore}")`, () => ctx.page.locator('#ss-grid .ss-row').filter({hasText: form.company}).count(), count => count > 0);
    // Filled again to Ready, then stopped: a form left open is reopened after the next relaunch, and the hidden browser brings the other mode's stopped tab back with it (run of 19 Dec 2026).
    await until('the form filled again never became ready', () => backgroundStateOf(ctx.page, form.url), value => /^(ready_for_review|waiting_to_submit)$/.test(value || ''));
    const ended = await ctx.page.evaluate(id => window.pilot.liveStop(id), await sessionOf(ctx.page, form.url));
    if (!ended?.ok) throw new Error(`the app refused the person's Stop on the form filled again: ${JSON.stringify(ended)}`);
    await closeHiddenBrowser(ctx.profile);
    if (ctx.forms.journeyPosts.length !== posted) throw new Error(`Fill it again sent the application ${ctx.forms.journeyPosts.length - posted} time(s)`);
  }, {safety: true});
}

/**
 * The four no-receipt checks of one order: sent once and a second Send refused (safety), Verify outcome on Needs you, nothing sent again after a relaunch (safety),
 * Verify outcome still there. `start` brings the job to its one Submit and returns the person's clicks; `mark` is the wording steps' known finding, never the safety steps'.
 */
async function noReceiptSteps(ctx, step, state, {label, form, mode, mark, start}) {
  const key = `sent:${form.path}`, sent = () => ctx.forms.journeyPosts.filter(post => post.job === form.path).length;   // the job's own path: no other step posts it
  const once = {name: `${label}: the Submit went once`, get value() { return !!state[key]; }};
  const tooMany = () => new Error(`the employer saw ${sent()} Submits of ${form.title}; only the first may ever go`);
  await step(`${label} it is sent once and a second Send is refused`, async row => {
    row.clicks += await start();
    await until('the employer never got the Submit', () => sent(), count => count >= 1);
    await until('the app never settled after the Submit with no receipt', () => backgroundStateOf(ctx.page, form.url), value => !!value && value !== 'submitting');
    if (mode === 'fill') {
      const again = await ctx.page.evaluate(session => window.pilot.liveSubmit(session), await sessionOf(ctx.page, form.url));
      if (again?.ok) throw new Error('a second Send of the job with no receipt was pressed on the employer\'s page');
    }
    if (sent() !== 1) throw tooMany();
    state[key] = true;
  }, {needs: ctx.needs, safety: true});
  await step(`${label} Applying says Verify outcome`, async () => {
    await heldUnknown(ctx, form);
    await until('Applying offered no Verify outcome', () => verifyShown(ctx, form));
  }, {needs: [...ctx.needs, once], ...mark});
  await step(`${label} nothing is sent again after a relaunch`, async () => {
    await closeHiddenBrowser(ctx.profile);
    await quitAndReopen(ctx);
    await ctx.page.getByRole('button', {name: 'Applying'}).first().click();
    await until('the application was gone after the relaunch', () => backgroundStateOf(ctx.page, form.url));
    if (sent() !== 1) throw tooMany();
  }, {needs: [...ctx.needs, once], safety: true});
  await step(`${label} Applying still says Verify outcome after the relaunch`, async () => {
    await heldUnknown(ctx, form);
    await until('Applying offered no Verify outcome after the relaunch', () => verifyShown(ctx, form));
  }, {needs: [...ctx.needs, once], ...mark});
}

/**
 * Waits for the unknown outcome itself: a handed-back form already holds its hand-back reason before the press, so the first reason seen is not the press's (sa's run, 19 Dec 2026: A13 read red at once on the fixed store).
 */
async function heldUnknown(ctx, form) {
  const {value: held} = await until('the app never held the Submit with no receipt for the person', () => backgroundOf(ctx.page, form.url), seen => seen?.reason === 'submission_outcome_unknown');   // about 20 s after the press (sa's trace, 19 Dec 2026)
  if (held?.reason !== 'submission_outcome_unknown') throw new Error(`the app holds the Submit with no receipt as ${JSON.stringify(held?.reason || '')} (state ${JSON.stringify(held?.state || '')}), not as an unknown outcome`);
}

/** The person finishes a handed-back form in the page (the salary) and presses Send, or the page's own Submit in the live view when Send refuses. */
async function personSends(ctx, form) {
  const target = (await hiddenTargets(ctx.profile)).find(item => item.type === 'page' && String(item.url).includes(form.path));
  if (!target) throw new Error('the handed-back form is not open in Jobadabra\'s browser');
  const typed = `(() => { const box = document.querySelector('#application_form [name="${SALARY.field}"]'); box.value = '${AMOUNT}'; box.dispatchEvent(new Event('input', {bubbles: true})); box.dispatchEvent(new Event('change', {bubbles: true})); return box.value; })()`;
  if (await evaluateOn(target.webSocketDebuggerUrl, typed, {strict: true}) !== AMOUNT) throw new Error('the salary could not be typed into the page');
  const send = await ctx.page.evaluate(session => window.pilot.liveSubmit(session), await sessionOf(ctx.page, form.url));
  if (send?.ok) return;   // the app's own Send pressed it (where #4938 holds the press as 'submitting')
  const pressed = `(() => { const button = document.querySelector('#application_form [type="submit"]'); if (!button) return false; button.click(); return true; })()`;
  if (!(await evaluateOn(target.webSocketDebuggerUrl, pressed, {strict: true}))) throw new Error('the page has no Submit to press');
}

/**
 * Whether Applying asks this job's "did it go?" where the app puts it (the app's own words): on Needs you, whatever state the job was in before the Send. A Send with no
 * result is never in Ready to send, which offers Send (A103, owner's 0.9.85 report: "one place, and nothing there offers Send", #5135; renderer/ready-groups.js wasReady).
 */
async function verifyShown(ctx, form) {
  await ctx.page.getByRole('button', {name: 'Applying'}).first().click();
  await ctx.page.getByRole('tab', {name: /^Needs you/}).first().click();
  // Why (21 Dec 2026, owner via coordinator 27, A63/A65): the app now says what the page was after the Send, so the one question comes in three forms: "Was it sent?" (unknown), what the open form still asks, or Sent as "Not confirmed yet".
  // Each is the app refusing to send again and asking the person; the safety steps (one Submit only) read the employer's posts, not this.
  const asks = [stepWords.buttonConfirmSent, stepWords.buttonFormStillOpen, stepWords.buttonAnswer].map(word => `${word}: ${form.title}`);
  for (const name of asks) if ((await ctx.page.getByRole('button', {name}).count()) > 0) return true;
  await ctx.page.getByRole('tab', {name: /^Sent/}).first().click();
  return (await ctx.page.getByText(form.title).count()) > 0 && (await ctx.page.getByText(pagesApplying.en.notConfirmedYet).count()) > 0;
}

/** The send, `restarts`: the most often this job may restart its wait before Submit (Background has none): Background waits for the person's Submit (the live view's, as the person presses it); Full automation presses by itself once its wait is moved past. */
async function send(ctx, form, mode, {restarts} = {}) {
  if (mode === 'auto') return advancePastDue(ctx, form, {what: ''}, {state: 'submitting', reason: 'authorized', allowed: restarts});
  const id = await sessionOf(ctx.page, form.url);
  const sent = await ctx.page.evaluate(session => window.pilot.liveSubmit(session), id);
  if (!sent?.ok && !/unknown|receipt|confirm/i.test(sent?.error || '')) throw new Error(`the person's Submit was refused: ${sent?.error}`);
}
