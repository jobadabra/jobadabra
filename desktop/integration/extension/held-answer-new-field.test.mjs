// Integration test (extension layer): an answer given in the drawer makes the form ask something new (A01 2/2, via coordinator 27, 19 Dec 2026).
// The held page takes the answer, a new required field appears, and the job must be the person's again: never Ready to send, and in Full automation no wait before Submit starts.
// Real: the extension as the app copies it for its hidden browser (owned), a headless Chromium, the app's controller, store and answer path (lib/held-answer.js). Stood in: the engine's store
// (kept in memory), the employer's page (a fictional form, answered by this test) and the form judge, which always says "ready": the page's own required fields must hold the job back, not the AI.
/* global chrome */
import assert from 'node:assert/strict';
import {rmSync} from 'node:fs';
import {after, before, test} from 'node:test';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {createBackgroundApplyController} from '../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../lib/background-apply-store.js';
import {answerHeld} from '../../lib/held-answer.js';
import {KIT_SECTION} from '../../lib/store/kit-section.js';
import {openNightBrowser} from '../../ready-fill/night-browser.mjs';
import {createStandIn} from '../../ready-fill/stand-in.mjs';

const CAP_MS = 90000;   // hang guard only: each stage takes seconds
const OWNER = 'stand-in-owner', NOW = Date.parse('2026-12-19T10:00:00Z');
const urlOf = mode => `https://jobs.example.test/apply/${mode}`;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n').toString('base64');
const field = (id, label, type = 'text') => `<p><label for="${id}">${label} *</label> <input id="${id}" name="${id}" type="${type}" required></p>`;
// Typing the salary adds a second required question, as forms with follow-ups do.
const PAGE = `<!doctype html><html lang="en"><head><title>Apply: Analyst</title></head><body><h1>Apply for Analyst</h1><form id="f" method="post">
${field('first_name', 'First name')}${field('last_name', 'Last name')}${field('email', 'Email', 'email')}<p><label for="resume">Resume *</label> <input id="resume" name="resume" type="file" required></p>
${field('salary', 'Expected annual salary (GBP)')}<div id="more"></div><button type="submit">Submit Application</button></form>
<script>document.getElementById('salary').addEventListener('input', event => { if (event.target.value && !document.getElementById('bonus')) document.getElementById('more').innerHTML = ${JSON.stringify(field('bonus', 'Expected yearly bonus (GBP)'))}; });</script></body></html>`;

let standIn, context, worker, profile, app;
const worlds = {}, posts = [], told = [];   // told: what the extension reported at each check and the app's answer, the evidence a red prints

/** The app for one job: the real controller and store over an engine store in memory; its hidden browser is this test's Chromium, reached through the extension's own entry. */
function world(mode) {
  const url = urlOf(mode), row = {id: `app-${mode}`, url, stage: 'Kit ready'}, sections = new Map([[KIT_SECTION, '```json\n{"eligible": true, "answers": []}\n```']]), records = new Map();
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return row;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return [];
    if (entity === 'events' && method === 'add') return {id: 'e1', ...args};
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(each => each.url === u && !each.outcome).pop() || null, record: id => records.get(id) || null,
    report: () => {}, remove: id => records.delete(id), startForm: given => (records.set(given.id, {...given, kind: 'form', status: 'running', outcome: ''}), records.get(given.id))};
  const held = (name, ...args) => worker.evaluate(([key, given]) => globalThis.__jobPilottoBackgroundSessions[key](...given), [name, args]);
  const browser = {ready: () => true, start: async () => ({owner: OWNER}), closeSession: async () => true, wake: () => {}, sessionsWithPage: async ids => new Set(ids),
    answer: (session, answers, options) => held('answer', session, answers, options), goOn: async session => (await held('goOn', session)) === true};
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => `attempt-${mode}`});
  let ids = 0;
  const config = () => ({mode, chosenAt: 'c1', ...(mode === 'auto' ? {autoConfirmedAt: 'confirmed-1', auto: {waitMin: 5}} : {})});
  const controller = createBackgroundApplyController({}, {store, now: () => NOW, uuid: () => `${mode}${++ids}abcdefgh`, terminals, started: NOW - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},
    config, browser, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {controller, store, url, mode, item: async () => { const state = await store.read(url); return {...records.get(state.session), background: {...state, mode: state.mode}}; }};
}

/** The app's answer to one message of the extension, kept for a red's evidence. */
async function handled(body) {
  const reply = await app.controller.handle(body);
  if (body?.action !== 'poll') told.push({action: body?.action, reason: body?.reason, requiredComplete: body?.requiredComplete, pageCurrent: body?.pageCurrent, safe: body?.safe, reply: {reason: reply?.reason, state: reply?.state?.state || reply?.state}});
  return reply;
}

before(async () => {
  const judge = async body => {
    if (body?.phase !== 'form' || !body.background) return {};
    const answer = {answer: 'ready', needs: '', needsKind: '', botCheck: false, loginWall: false, accountCreation: false, step: 'final', nextControl: '', submitControl: 'Submit Application', confidence: 0.95, blockedKind: ''};
    return {ok: true, ...answer, background: await app.controller.judgment(body, answer)};
  };
  const jobs = ['fill', 'auto'].map(mode => ({id: mode, url: urlOf(mode), title: 'Analyst', company: 'Lakeside Payments', kit: {answers: []}, cv: PDF, letterPdf: ''}));
  standIn = await createStandIn({contact: CONTACT, jobs}, {background: handled, pageKind: () => ({role: 'form', kind: 'form', botCheck: false, by: 'ai'}), routes: {'/extension/account-judge': judge}});
  ({context, worker, profile} = await openNightBrowser({chromium, standIn, extensionDir: EXTENSION_DIR, owned: true, storage: {backgroundOwner: OWNER}}));
  await context.route('https://jobs.example.test/**', route => {   // the fictional employer: nothing reaches a network
    if (route.request().method() === 'POST') posts.push(route.request().url());
    return route.fulfill({contentType: 'text/html; charset=utf-8', body: PAGE});
  });
  for (const mode of ['fill', 'auto']) worlds[mode] = world(mode);
});

after(async () => {
  await context?.close();
  await standIn?.close();
  if (profile) rmSync(profile, {recursive: true, force: true});
});

/** Reads the job's stored state until `accepts` takes it; a held form also waits for the extension's own record of the hold, written after the app's (a person answers long after both). A hang says the last state read. */
async function settled(job, accepts, what) {
  at(what);
  let state = null;
  for (const stop = Date.now() + capOf(CAP_MS); Date.now() < stop;) {
    state = await job.store.read(job.url);
    if (state && accepts(state) && (!onHold(state) || await worker.evaluate(async id => (await chrome.storage.local.get('backgroundApplySessions')).backgroundApplySessions?.[id]?.manualRequired === true, state.session))) return state;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`${what}: last state ${JSON.stringify(state && {state: state.state, reason: state.reason, readyAt: state.readyAt})}; checks: ${JSON.stringify(told.slice(-5))}`);
}
const onHold = state => state.state === 'needs_user_handoff';

for (const [mode, label, done] of [['fill', 'Background', 'ready_for_review'], ['auto', 'Full automation', 'waiting_to_submit']]) {
  test(`${label}: an answer that makes the form ask something new keeps the job with the person, until that is answered too`, {timeout: CAP_MS + 30000}, clocked(CAP_MS + 15000, async () => {
    onHang(() => context?.close()); onHang(() => standIn?.close());
    const job = app = worlds[mode];
    const queued = await job.controller.enqueue([{url: job.url, title: 'Analyst', company: 'Lakeside Payments'}], mode);
    assert.equal(queued.ok, true, queued.error);
    at('the poll that hands the job over');
    await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
    const asked = await settled(job, onHold, 'the filled form held for its salary');
    assert.equal(asked.reason, 'incomplete_or_uncertain');
    assert.equal(asked.readyAt || 0, 0, 'nothing was ready yet');
    const page = context.pages().find(each => each.url().startsWith(job.url));
    assert.equal(await page.locator('#bonus').count(), 0, 'the follow-up question is not there yet');

    at('the first answer');
    const first = await answerHeld(await job.item(), [{label: 'Expected annual salary (GBP)', value: '85000'}], job.controller.heldParts);
    assert.deepEqual([first.ok, first.written?.map(each => each.ok)], [true, [true]], JSON.stringify(first));
    assert.equal(await page.locator('#salary').inputValue(), '85000');
    assert.equal(await page.locator('#bonus').count(), 1, 'the answer made the form ask for the bonus');
    const again = await settled(job, onHold, 'the form held for the new question');
    assert.deepEqual([again.reason, again.readyAt || 0, again.readyToSendAt || 0], ['incomplete_or_uncertain', 0, 0], 'never ready with the new question open: no Ready to send, no wait before Submit');

    at('the second answer');
    const second = await answerHeld(await job.item(), [{label: 'Expected yearly bonus (GBP)', value: '5000'}], job.controller.heldParts);
    assert.equal(second.ok, true, JSON.stringify(second));
    const ready = await settled(job, state => state.state === done, 'the form ready once both are answered');
    assert.equal(ready.session, asked.session, 'the same run, on the same page');
    assert.equal(await page.locator('#salary').inputValue(), '85000', 'the first answer is still there');
    assert.deepEqual(posts, [], 'nothing was sent');
  }));
}
