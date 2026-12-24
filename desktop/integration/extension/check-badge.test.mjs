// Integration test (extension layer, A221): a form with an invisible check's corner badge is filled and Ready, and Full automation's one press goes through; if the site then puts up a real check, the person gets it.
// Why (23 Dec 2026, seen live; owner: "Yes, ignore the badge (Recommended)"): the badge was listed as a check to solve, so a completely filled form waited in "Solve the check" for good.
// Real: the extension as the app copies it for its hidden browser (owned), a headless Chromium, the app's controller, store and drawer card. Stood in: the engine's store (in memory), the fictional employer, the badge
// and the check (a plain button on another site), and the AI, which answers from each page's own truth. Nothing here solves a real check, reaches a network or sends to anyone: the form's submit is caught in the page.
/* global document, window */
import assert from 'node:assert/strict';
import {rmSync} from 'node:fs';
import {after, before, test} from 'node:test';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {createBackgroundApplyController} from '../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../lib/background-apply-store.js';
import {judgeConfirmation} from '../../lib/server-pages.js';
import {KIT_SECTION} from '../../lib/store/kit-section.js';
import {openNightBrowser} from '../../ready-fill/night-browser.mjs';
import {createStandIn} from '../../ready-fill/stand-in.mjs';
import {liveCard} from '../../renderer/live-card.js';

const CAP_MS = 60000;   // hang guard only, for one wait: a fill took 41 s on a busy Mac (21 Dec 2026), and the extension's own watch of a press takes 20 s
const OWNER = 'stand-in-owner', HOST = 'https://jobs.example.test', CHECK = 'https://check.example.org/', BADGE = 'https://badge.example.org/', SUBMIT = 'Submit Application';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n').toString('base64');
const field = (id, label, type = 'text') => `<p><label for="${id}">${label} *</label> <input id="${id}" name="${id}" type="${type}" required></p>`;
const page = (title, body) => `<!doctype html><html lang="en"><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;
// The badge as the recorded pages draw it (desktop/e2e/recorded/chosen-picklist-judged-1); Submit is caught, counted and answered by a check drawn over the form.
const BADGE_BOX = `<div style="position:fixed;bottom:14px;right:-186px;width:256px;height:60px;overflow:hidden"><div><iframe src="${BADGE}anchor?size=invisible" width="256" height="60" title="check"></iframe></div>
<textarea name="g-recaptcha-response" style="display:none"></textarea></div>`;
const FORM = page('Apply for Analyst', `<form id="form">${field('first_name', 'First name')}${field('last_name', 'Last name')}${field('email', 'Email', 'email')}
<p><label for="resume">Resume *</label> <input id="resume" name="resume" type="file" required></p><button type="submit">${SUBMIT}</button></form>${BADGE_BOX}
<script>window.sends = 0; document.getElementById('form').addEventListener('submit', event => { event.preventDefault(); window.sends += 1; const frame = document.createElement('iframe');
  frame.src = '${CHECK}'; frame.style = 'position:absolute;left:40px;top:40px;width:400px;height:300px;z-index:2000000000;border:0;background:#fff'; document.body.append(frame); });</script>`);
// The same form with one more required question nothing of the applicant answers.
const ASKS = FORM.replace('<p><label for="resume">', `${field('heard', 'Where did you hear about this role?')}<p><label for="resume">`);
const CHECK_PAGE = `<!doctype html><title>check</title><body style="margin:0"><input id="typed" style="width:400px;height:60px;box-sizing:border-box">
<button style="position:absolute;left:0;top:100px;width:400px;height:200px" onclick="parent.postMessage('passed', '*')">I am a person</button></body>`;

let standIn, context, profile, worker, job, runs = 0;   // runs: each application its own session, as in the app
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function world(mode) {
  const url = `${HOST}/form`, row = {id: 'app-1', url, stage: 'Kit ready'}, sections = new Map([[KIT_SECTION, '```json\n{"eligible": true, "answers": []}\n```']]), records = new Map(), events = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'applications' && ['get', 'update'].includes(method)) return row;
    if (entity === 'events' && method === 'list') return events.filter(event => !args.kind || event.kind === args.kind);
    if (entity === 'events') { events.push({...args}); return {id: `e${events.length}`, ...args}; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(each => each.url === u && !each.outcome).pop() || null, get: id => records.get(id) || null, record: id => records.get(id) || null,
    report: () => {}, remove: id => records.delete(id), startForm: given => (records.set(given.id, {...given, kind: 'form', status: 'running', outcome: ''}), records.get(given.id))};
  const store = createBackgroundApplyStore({}, {call});
  const browser = {ready: () => true, start: async () => ({owner: OWNER}), closeSession: async () => true, wake: () => {}, sessionsWithPage: async ids => new Set(ids)};
  const controller = createBackgroundApplyController({}, {store, uuid: () => `${++runs}-badge-${mode}`, terminals, started: Date.now() - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},   // clock: relative the app started just before this test's own presses
    config: () => ({mode, chosenAt: 'c1', autoConfirmedAt: 'confirmed-1', auto: {waitMin: 0}}), browser, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {mode, looks: [], firstSays: '', secondSays: 'none', asks: false, controller, store, url, terminals, events, marked: [], background: () => terminals.list()[0]?.background || {}};
}

before(async () => {
  const judge = async body => {
    if (body?.phase !== 'form' || !body.background) return {};
    job.looks.push({again: body.again || '', badge: body.sketch?.cornerBadge === true});
    // The judge as it was seen live: it names a check on the first look (job.firstSays), and the second look answers with `check`.
    if (job.firstSays && !body.again) { const named = {answer: 'needs_person', needs: '', needsKind: 'other', botCheck: true, step: 'final', nextControl: '', submitControl: '', confidence: 0.9, blockedKind: ''}; return {ok: true, ...named, background: await job.controller.judgment(body, named)}; }
    if (body.again && job.secondSays !== 'none') return {ok: true, answer: 'needs_person', botCheck: true, check: job.secondSays, confidence: 0};
    const answer = {...(body.again ? {check: 'none'} : {}), answer: 'ready', needs: '', needsKind: '', botCheck: false, loginWall: false, accountCreation: false, step: 'final', nextControl: '', submitControl: SUBMIT, confidence: 0.95, blockedKind: ''};
    return {ok: true, ...answer, background: await job.controller.judgment(body, answer)};
  };
  const confirmation = body => judgeConfirmation({}, body, {client: null, background: job.controller, sessions: job.terminals, mark: async url => { job.marked.push(url); return {ok: true}; },
    judge: async (_client, seen) => ({confirmation: /received your application/.test(seen.text), botCheck: false, host: 'jobs.example.test', path: '', inputs: seen.inputs})});
  standIn = await createStandIn({contact: CONTACT, jobs: [{id: 'form', url: `${HOST}/form`, title: 'Analyst', company: 'Lakeside Payments', kit: {answers: []}, cv: PDF, letterPdf: ''}]},
    {answer: () => ({answers: [], usd: 0}), background: body => job.controller.handle(body), pageKind: () => ({role: 'form', kind: 'form', botCheck: false, by: 'ai'}), routes: {'/extension/account-judge': judge, '/extension/confirmation': confirmation}});
  ({context, worker, profile} = await openNightBrowser({chromium, standIn, extensionDir: EXTENSION_DIR, owned: true, extraArgs: ['--site-per-process'], storage: {backgroundOwner: OWNER}}));
  await context.route(url => [HOST, ...[CHECK, BADGE].map(each => new URL(each).origin)].includes(url.origin), route => {   // the fictional employer and the check's own site: nothing reaches a network
    const url = new URL(route.request().url());
    return route.fulfill({contentType: 'text/html; charset=utf-8', body: url.origin === new URL(CHECK).origin ? CHECK_PAGE : url.origin === new URL(BADGE).origin ? '<!doctype html>' : job.asks ? ASKS : FORM});
  });
});

after(async () => {
  await context?.close();
  await standIn?.close();
  if (profile) rmSync(profile, {recursive: true, force: true});
});

/** Polls as the app's alarm does until `seen()` holds; a hang says the last state. */
async function until(what, seen) {
  at(what);
  for (const stop = Date.now() + capOf(CAP_MS); Date.now() < stop;) {
    if (await seen()) return;
    await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
    await sleep(200);
  }
  throw new Error(`${what}: last state ${JSON.stringify(await job.store.read(job.url))}`);
}
const tabOf = () => context.pages().find(each => each.url().startsWith(job.url));
async function apply(mode, says = {}) {
  job = Object.assign(world(mode), says);
  assert.equal((await job.controller.enqueue([{url: job.url, title: 'Analyst', company: 'Lakeside Payments'}], mode)).ok, true);
}

test('a filled form with only the corner badge is Ready for the person\'s Submit, and nothing is sent', {timeout: CAP_MS + 30000}, clocked(CAP_MS + 15000, async () => {
  onHang(() => context?.close()); onHang(() => standIn?.close());
  await apply('fill');
  await until('filled, waiting for Submit', () => job.background().state === 'ready_for_review');
  const tab = tabOf();
  assert.equal(await tab.evaluate(() => window.sends), 0);
  // The panel on the page says the same: its words and its count follow (the owner saw "Needs you" there on a page with no check, 23 Dec 2026).
  const panel = () => tab.evaluate(() => [...(document.getElementById('jobadabra-review-host')?.shadowRoot?.querySelectorAll('*') || [])].filter(each => !each.children.length && each.tagName !== 'STYLE' && each.checkVisibility()).map(each => each.textContent.trim()).filter(Boolean).join(' | '));
  await until('the panel says it is ready', async () => /every required field is filled/.test(await panel()));
  assert.doesNotMatch(await panel(), /Needs you|action is needed|not a robot|check/i);
  await tab.close();
}));

test('after Full automation\'s press the invisible check puts up a real one: the person gets it, it is never counted as sent and never pressed again', {timeout: CAP_MS + 60000}, clocked(CAP_MS + 45000, async () => {
  await apply('auto');
  await until('the press', async () => !!(await job.store.read(job.url))?.attempt);
  const tab = tabOf();
  await until('the app was told of the check', () => liveCard(job.background()).kind === 'check');
  const {attempt, submittedAt} = await job.store.read(job.url);
  await until('25 s after the press', () => Date.now() - submittedAt > 25_000);   // past the press watch's own 20 s
  const state = await job.store.read(job.url);
  assert.deepEqual([liveCard(job.background()).kind, state.manualOverride, state.reason], ['check', true, 'captcha_runtime'], 'the person\'s to solve');   // words-ok: our own hand-off reason id
  assert.deepEqual([state.attempt, state.receiptAt || 0, job.marked, await tab.evaluate(() => window.sends)], [attempt, 0, [], 1], 'one press, never counted as sent');
  await tab.close();   // the next test finds its own tab by this address
}));

// Why (24 Dec 2026, seen live, via coordinator 27): the judge called such a page a check, twice, once right after the person's pass; a full form stood in "Solve the check" with nothing to solve.
test('the judge names a check on a full form whose page has only the badge: a second look says none, and the form is Ready with nothing handed over', {timeout: CAP_MS + 30000}, clocked(CAP_MS + 15000, async () => {
  await apply('fill', {firstSays: 'check'});
  await until('filled, waiting for Submit', () => job.background().state === 'ready_for_review');
  assert.ok(job.looks.some(look => look.again === 'check'), 'it was looked at again');
  assert.ok(job.looks.every(look => look.badge === (look.again === 'check')), `the badge is told on the second look, and only there: ${JSON.stringify(job.looks)}`);
  assert.equal((await job.store.read(job.url)).manualOverride, false, 'no hand-over was made');
  const tab = tabOf();
  assert.equal(await tab.evaluate(() => window.sends), 0);
  await tab.close();
}));

test('a second look that is unsure leaves the check with the person; their "Check again" has the page judged afresh', {timeout: CAP_MS + 30000}, clocked(CAP_MS + 15000, async () => {
  await apply('fill', {firstSays: 'check', secondSays: 'unsure'});
  await until('handed to the person', () => liveCard(job.background()).kind === 'check');
  assert.equal((await job.store.read(job.url)).reason, 'captcha_runtime');   // words-ok: our own hand-off reason id
  // A hold that exists is never lifted from an old verdict: the person's "Check again" takes a fresh look at the page, and that look decides.
  const tab = tabOf(), before = job.looks.length;
  assert.equal((await job.store.read(job.url)).manualOverride, true, 'still held: nothing lifted it meanwhile');
  job.secondSays = 'none';
  await tab.locator('#jobadabra-review-host .verify .v-again').click();   // one press is enough: a look of the app's own that was under way at the press must not hold the passed form again
  await until('Ready after the fresh look', () => job.background().state === 'ready_for_review');
  assert.ok(job.looks.slice(before).some(look => look.again === 'check'), 'the page was judged again, not the old verdict reused');
  assert.equal(await tab.evaluate(() => window.sends), 0);
  await tab.close();
}));

// Why (24 Dec 2026, seen live, via coordinator 27): the drawer said only "A bot check needs you" for such a form: no question named, no Send, and no check on the page to solve.
test('one required question still empty and the judge names a check on a page with only the badge: the person gets the question, not a check', {timeout: CAP_MS + 30000}, clocked(CAP_MS + 15000, async () => {
  await apply('fill', {firstSays: 'check', asks: true});
  await until('handed to the person', () => job.background().manualOverride === true);
  const state = await job.store.read(job.url);
  assert.deepEqual([state.reason, liveCard(job.background()).kind === 'check'], ['incomplete_or_uncertain', false], 'held for its question');   // words-ok: our own hand-off reason id
  assert.ok(job.looks.every(look => !look.again), 'no second ask: the form is not complete yet');
  assert.equal(await tabOf().evaluate(() => window.sends), 0);
  await tabOf().close();
}));
