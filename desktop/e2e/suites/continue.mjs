// An application stopped at about 70% goes on from there (owner, 20 Dec 2026, via coordinator 27: "If the filling/applying reach a state. For example 70%... We should only continue from that
// state if possible"): the practice form stops at step 2, the person edits, clears, ticks and picks their own CV, and each way back in must bring exactly that state, with nothing made or asked twice.
// Plan: docs/superpowers/plans/2026-12-20-continue-an-application.md. Never a PR check or the beta gate: apply-journey.yml runs it beside the journey. Never an employer, never the person's app or data.
// An entry that fails today is not in here: the PR that fixes it adds its step.
// Job: prove the apply journey
import fs from 'node:fs';
import path from 'node:path';
/* global window */
import {CONTACT, POSTING} from '../lib/apply-fixtures.mjs';
import {installApplyAnswers} from '../lib/apply-answers.mjs';
import {advancePastDue, startJob} from '../lib/apply-hold.mjs';
import {askedBy} from '../lib/ai-proxy.mjs';
import {HIDDEN_NEED, backgroundOf, closeHiddenBrowser, linkRuntime, sessionOf, withFormJudge} from '../lib/background-proof.mjs';
import {CLEARED, CONTINUE_JOBS, EDITED, OWN_CV, SENDS, continueJobs, withSteps} from '../lib/continue-forms.mjs';
import {logCursor} from '../lib/app-log.mjs';
import {done, formState, personWorks, wentWrong} from '../lib/continue-steps.mjs';
import {journeyReport, until} from '../lib/journey-steps.mjs';
import {addKitJob, removeJobsByUrl, stageOf} from '../lib/seed-data.mjs';
import {ensureSetUp} from '../lib/seed.mjs';

export const name = 'continue';
export const cadence = 'manual';   // never chosen by a push or a schedule of the main e2e: apply-journey.yml names it
export const offlineAi = true;
export const realAi = false;
export const browser = true;   // the fixture forms server and its host map: the hidden browser reaches the practice forms only, never a real site
export const engine = 'api';   // the AI stand-in answers, which needs the API engine
export const keepGoing = true;
export const minutes = 20;
export const aggregateBudget = false;   // each step waits on its own state for as long as the run allows; the workflow's step limit ends a hung run
export const store = 'sqlite';

const MODES = [{mode: 'fill', label: 'Background'}, {mode: 'auto', label: 'Full automation'}];
const HANDED = held => held?.state === 'needs_user_handoff';
const AMOUNT = '85000';   // the fictional applicant's salary, typed by the test as the person

/** Plays every entry that works today, in Background, then in Full automation. Takes the harness context; each step records its own result. */
export async function run(ctx) {
  const report = journeyReport();
  await ensureSetUp(ctx);
  await ctx.run('continue: the app has an applicant with a CV and the practice form', async () => {
    if (!ctx.forms?.journeyPosts) throw new Error('no practice forms server: the hidden browser would reach real sites (export const browser = true)');
    await ctx.page.evaluate(contact => window.pilot.saveContact(contact), CONTACT);
    await removeJobsByUrl(ctx, CONTINUE_JOBS.map(form => form.url));
    installApplyAnswers(ctx);
    ctx.proxy.setCanned(withSteps(withFormJudge(ctx.proxy.canned(), 'Submit Application')));
    const unlinked = linkRuntime(ctx.profile);
    if (unlinked) throw new Error(unlinked);
  }, {needs: [...ctx.needs, HIDDEN_NEED], critical: true});
  try { for (const each of MODES) await entriesOf(ctx, report, each); } finally { report.write(ctx.ARTIFACTS); }
}

async function entriesOf(ctx, report, {mode, label}) {
  const jobs = continueJobs(mode), ownFile = path.join(ctx.profile, OWN_CV);
  const step = async (title, body) => {
    const row = {mode: label, step: title, ms: {}, clicks: 0};
    try { await ctx.run(`continue ${label}: ${title}`, () => body(row), {needs: ctx.needs, safety: true}); } finally { report.add({...row, outcome: ctx.runner.results.at(-1)?.status || 'not run'}); }
  };
  await step('Fill it again on a closed form goes on from step 2 with the person\'s edits, box and file', async row => {
    const form = jobs.refill, {before, session} = await stoppedAtStepTwo(ctx, form, mode, ownFile, row);
    // The press needs the page gone: the app answers "busy, try again" while the browser still answers (lib/continue-application.js pageOf).
    if (!await closeHiddenBrowser(ctx.profile)) throw new Error('the hidden browser was still running when the step\'s time ran out, so its page was not gone before Fill it again');
    await goesOn(ctx, form, {before, session, mode, row, press: () => ctx.page.evaluate(id => window.pilot.sessionFillAgain(id), session)});
  });
  if (mode !== 'auto') return;
  await step('Full automation sends a form the kit answers whole by itself, once, and the receipt puts it in Sent', async row => {
    const form = SENDS.kit, began = Date.now();
    await startJob(ctx, {form, mode, waitMin: 5, canned: ctx.proxy.canned(), seed: job => kitJob(ctx, job)});
    const post = await sendsOnce(ctx, form, row, began);
    if (post.filled.length !== 9) throw new Error(`the sent form carried ${post.filled.length} of 9 fields: ${post.filled.join(', ')}`);
  });
  await step('Full automation sends a form the person finished, after Fill it again, once and with what they gave', async row => {
    const form = SENDS.reopened, {session} = await stoppedAtStepTwo(ctx, form, mode, ownFile, row, {salary: AMOUNT});
    if (!await closeHiddenBrowser(ctx.profile)) throw new Error('the hidden browser was still running when the step\'s time ran out, so its page was not gone before Fill it again');
    const began = Date.now(), pressed = await ctx.page.evaluate(id => window.pilot.sessionFillAgain(id), session);
    if (pressed?.ok === false) throw new Error(`Fill it again was refused: ${pressed.error}`);
    const post = await sendsOnce(ctx, form, row, began), wrong = [];
    if (post.values[EDITED.field] !== EDITED.value) wrong.push(`${EDITED.field} went as "${post.values[EDITED.field] ?? ''}", not the person's "${EDITED.value}"`);
    if (post.values[CLEARED]) wrong.push(`${CLEARED}, which the person cleared, went as "${post.values[CLEARED]}"`);
    if (post.salary !== AMOUNT) wrong.push(`the salary went as "${post.salary}"`);
    if (post.values.resume !== OWN_CV) wrong.push(`the CV went as "${post.values.resume ?? ''}", not the person's own`);
    if (wrong.length) throw new Error(wrong.join(' · '));
  });
}

/** Adds the step's job, after removing every practice job: Start takes the first job it finds, so one left by a step that failed must not be the one it starts. */
const kitJob = async (ctx, job) => {
  await removeJobsByUrl(ctx, CONTINUE_JOBS.map(form => form.url));
  return addKitJob(ctx, {title: job.title, company: job.company, url: job.url, kit: {answers: job.kit, cover_letter: '', check_before_sending: [], eligible: true}, description: POSTING});
};

/** Full automation's own send of `form`: its wait, its one press, the receipt and Sent; then nothing more is sent. -> the one post the employer saw. */
async function sendsOnce(ctx, form, row, began) {
  const posted = () => ctx.forms.journeyPosts.filter(post => post.job === form.path);
  const {value: waiting} = await until('the job never came to its wait before Submit, nor to the person', () => backgroundOf(ctx.page, form.url), seen => seen?.state === 'waiting_to_submit' || HANDED(seen));
  if (HANDED(waiting)) throw new Error(`the job went to the person instead of sending: ${waiting.reason || 'no reason given'}`);
  await advancePastDue(ctx, form, {what: ''}, {state: 'submitting', reason: 'authorized'});
  await until('the job never became Applied', () => stageOf(ctx, form.url), stage => stage === 'Applied');
  row.ms.sent = Date.now() - began;
  // A sent job leaves the queue (no record), or stays with a state past its Submit: either way nothing is pressing it any more.
  await until('the app never settled after the receipt', async () => (await backgroundOf(ctx.page, form.url)) || 'left the queue', seen => seen === 'left the queue' || !['submitting', 'waiting_to_submit'].includes(seen?.state));
  await closeHiddenBrowser(ctx.profile);
  const sent = posted();
  if (sent.length !== 1) throw new Error(`expected one Submit, the employer saw ${sent.length}`);
  return sent[0];
}

/** Starts `form`, waits until the app hands it over at step 2, and does the person's work there. -> {before: the state left, session}. */
async function stoppedAtStepTwo(ctx, form, mode, ownFile, row, work = {}) {
  fs.copyFileSync(ctx.cv, ownFile);
  fs.appendFileSync(ownFile, '\n% the person\'s own copy\n');   // another size than the kit's CV, so the two are told apart
  const began = Date.now();
  await startJob(ctx, {form, mode, waitMin: 5, canned: ctx.proxy.canned(), seed: job => kitJob(ctx, job)});
  await until('the application never got its session', () => sessionOf(ctx.page, form.url));
  await until('the form never stopped for the person', () => backgroundOf(ctx.page, form.url), HANDED);
  const stopped = await formState(ctx.profile, form);
  if (stopped?.step !== 2 || done(stopped) !== 8) throw new Error(`the form should stop at step 2 with 8 of 11 done: ${JSON.stringify(stopped)}`);
  row.ms.handed = Date.now() - began;
  const {state} = await personWorks(ctx, form, ownFile, work);
  return {before: state, session: await sessionOf(ctx.page, form.url)};
}

/** Presses the way back in and compares what comes back with what was left. */
async function goesOn(ctx, form, {before, session, mode, row, press}) {
  const asksFrom = ctx.proxy.stats.asks.length, fieldsFrom = (ctx.answerAsks || []).length, posted = ctx.forms.journeyPosts.length, began = Date.now();
  const fills = logCursor(ctx.profile, /\[extension\] fill: filled the form/);   // one per step the refill fills
  const pressed = await press();
  if (pressed?.ok === false) throw new Error(`the press was refused: ${pressed.error}`);
  await until('the form never opened again', () => formState(ctx.profile, form), Boolean);
  // Why (22 Dec 2026, A167, run 50981394878): "handed over and a form open" was true with step 2 still empty; the refill says it is done itself, once per step up to the one it was left on.
  await until('the refill never filled its way back and stopped for the person again', async () => ({fills: fills(), held: await backgroundOf(ctx.page, form.url), form: await formState(ctx.profile, form)}), seen => seen.fills >= before.step && HANDED(seen.held) && !!seen.form);
  row.ms.back = Date.now() - began;
  const after = await formState(ctx.profile, form), asks = ctx.proxy.stats.asks.slice(asksFrom), fields = (ctx.answerAsks || []).slice(fieldsFrom);
  console.log(`  the AI was asked after the press: ${askedBy(ctx.proxy.stats, asksFrom) || 'nothing'} · fields: ${fields.join(', ') || 'none'} · done ${done(before)} → ${done(after)}`);
  const wrong = wentWrong({before, after, asks, fields}), now = await sessionOf(ctx.page, form.url), held = await backgroundOf(ctx.page, form.url);
  if (now !== session) wrong.push('it became another session');
  if (held?.mode !== mode) wrong.push(`it runs in ${held?.mode}, not ${mode}`);
  if (ctx.forms.journeyPosts.length !== posted) wrong.push('it was sent');
  if (wrong.length) throw new Error(wrong.join(' · '));
  await closeHiddenBrowser(ctx.profile);
}
