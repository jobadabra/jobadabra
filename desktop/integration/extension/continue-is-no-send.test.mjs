/* global document, chrome */
// Guard: safety — a form of several steps (the real extension, a made-up employer and applicant). In Jobadabra's own hidden browser the app's own Continue is never told as
// the person's Submit, so the run never holds itself and reaches the last step; in the person's Chrome the extension goes on filling after their Continue and the confirmation at the end still marks the job.
// Why (21 Dec 2026, coordinator 27 on #5044): a press in Chrome holds every automatic send of its job (extension/person-press.js), so a run that told its own presses would stop itself.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {FORMS} from '../../e2e/lib/forms.mjs';
import {startRealExtension} from '../../e2e/lib/real-extension.mjs';
import {capOf, CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {pollUntil} from '../../e2e/lib/wait-on-state.mjs';
import {openNightBrowser} from '../../ready-fill/night-browser.mjs';
import {createStandIn} from '../../ready-fill/stand-in.mjs';
import {sessionTabUrl} from '../../lib/session-tab.js';

const TEST_MS = 90000, CAP = {timeout: TEST_MS + CLOSE_MS + 5000}, OWNER = 'stand-in-owner';
const CONTACT = {first_name: 'Test', last_name: 'Candidate', email: 'test.candidate@example.com', phone: '+41 79 555 01 23', location: 'Fictional Town'};
const HOST = FORMS.submitter.host, JOB = name => `https://${HOST}/steps/${name}`;
const field = (label, name) => `<label>${label} <input id="${name}" name="${name}" required></label>`;
const STEP1 = `<h2>Step 1 of 2: about you</h2>${field('First name', 'first_name')}${field('Last name', 'last_name')}${field('Email', 'email')}`;
const STEP2 = `<h2>Step 2 of 2: how to reach you</h2>${field('Phone', 'phone')}${field('First name on your contract', 'contract_first')}${field('Email for the contract', 'contract_email')}<button type="submit">Submit application</button>`;
const page = (body, script) => `<!doctype html><title>ML Engineer</title><body><h1>Apply: ML Engineer</h1><form id="f">${body}</form><script>const form = document.getElementById('f'); ${script}</script>`;
const SENDS = "form.addEventListener('submit', event => { event.preventDefault(); fetch('/sent', {method: 'POST'}); document.body.innerHTML = '<h1>Thank you for your application</h1><p>We have received it.</p>'; });";
// Continue as a plain button that swaps the step in place: the one kind the hidden browser presses (extension/next-step.js never presses a control that submits a form).
const IN_PLACE = page(`${STEP1}<button type="button" id="next">Continue</button>`, `document.getElementById('next').addEventListener('click', () => { form.innerHTML = ${JSON.stringify(STEP2)}; }); ${SENDS}`);
// Continue as the form's own submit button, step 2 at its own address: in the person's Chrome this press looks like a send.
const SUBMITS = page(`${STEP1}<button type="submit">Continue</button>`, "form.addEventListener('submit', event => { event.preventDefault(); location.href = '?step=2'; });"), SECOND = page(STEP2, SENDS);

/**
 * The made-up employer on this machine: {got: {sent}, rules, close}. `rules` sends its host here and every other host nowhere, so no page the extension opens can reach a real site.
 * Why not context.route: a tab the extension opens itself loads before Playwright holds it (21 Dec 2026: this test's first run loaded the host's real home page).
 */
async function employer() {
  const got = {sent: 0}, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-steps-cert-')), key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=jp-steps', '-keyout', key, '-out', cert], {stdio: 'ignore'});
  const server = https.createServer({key: fs.readFileSync(key), cert: fs.readFileSync(cert)}, (req, res) => {
    if (req.method === 'POST' && req.url === '/sent') got.sent++;
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(req.url === '/sent' ? 'ok' : IN_PLACE);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const close = async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, {recursive: true, force: true}); };
  return {got, close, rules: `MAP ${HOST} 127.0.0.1:${server.address().port}, MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost`};
}

const profiles = [];
after(() => { for (const profile of profiles) fs.rmSync(profile, {recursive: true, force: true}); });

test('the hidden browser goes from step 1 to the last step in Full automation and in Background, and tells no press of its own as the person\'s', CAP, clocked(TEST_MS, async () => {
  const events = [], asked = [], ended = new Map(); let pending = [];
  const jobs = [['auto00001', 'auto'], ['fill00001', 'fill']].map(([session, mode]) => ({session, mode, url: JOB(session)}));
  const background = body => {   // the app's controller, as lib/background-apply-controller.js judgment answers it
    if (body?.owner !== OWNER) return {ok: false};
    if (body.action === 'poll') { const given = pending; pending = []; return {ok: true, jobs: given, checks: [], handoffs: [], closes: []}; }
    asked.push(`${body.session} ${body.action} ${body.reason || body.proof || ''}`.trim());
    if (body.action === 'manual') { ended.set(body.session, `manual ${body.reason}`); return {ok: true, manual: true, reason: body.reason}; }
    if (body.action !== 'ready') return {ok: true};
    if (body.proof === 'middle') return {ok: true, continue: true};
    if (body.session.startsWith('fill')) { ended.set(body.session, 'ready for the person'); return {ok: true, review: true}; }
    return {ok: true, submit: true, attempt: `attempt-${body.session}`, control: 'Submit application', signature: 's'};
  };
  const judged = body => {
    if (body?.phase !== 'form' || body.background?.owner !== OWNER) return {};
    const last = /Step 2 of 2/.test(JSON.stringify(body)), step = last ? 'final' : 'middle';
    return {ok: true, answer: 'ready', needs: '', needsKind: '', botCheck: false, loginWall: false, accountCreation: false, step, nextControl: last ? '' : 'Continue', submitControl: last ? 'Submit application' : '', confidence: 0.95, blockedKind: '', background: {proof: step, signature: 's'}};
  };
  const confirmation = body => { ended.set(body?.background?.session, `confirmed ${body?.background?.attempt}`); return {ok: true, confirmation: true}; };
  const standIn = await createStandIn({contact: CONTACT, jobs: jobs.map(job => ({id: job.session, url: job.url, title: 'ML Engineer', company: 'Fictional Cloud', kit: {answers: []}, cv: '', letterPdf: ''}))}, {background, pageKind: () => ({role: 'form', kind: 'form', botCheck: false, by: 'ai'}),
    routes: {'/extension/account-judge': judged, '/extension/confirmation': confirmation, '/extension/event': body => { events.push(body?.type); return {ok: true}; }}});
  const site = await employer();
  onHang(() => standIn.close()); onHang(() => site.close());
  const {context, worker, profile} = await openNightBrowser({chromium, standIn, extensionDir: EXTENSION_DIR, owned: true, storage: {backgroundOwner: OWNER},
    extraArgs: [`--host-resolver-rules=${site.rules}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
  profiles.push(profile); onHang(() => context.close());
  try {
    pending = jobs.map(job => ({session: job.session, url: sessionTabUrl(job.url, job.session), mode: job.mode}));
    await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
    await pollUntil(async () => ended.size, size => size === jobs.length, {capMs: capOf(60000), log: () => {}});
    assert.deepEqual(Object.fromEntries(ended), {auto00001: 'confirmed attempt-auto00001', fill00001: 'ready for the person'}, asked.join(' | '));
    for (const {session} of jobs) assert.ok(asked.includes(`${session} ready middle`) && asked.includes(`${session} ready final`), `${session} passed its middle step: ${asked.join(' | ')}`);
    assert.equal(site.got.sent, 1, 'Full automation sent its form once; Background waits for the person');
    assert.deepEqual(events.filter(type => /^submit-/.test(type)), [], 'no press of the app was told as the person\'s');
  } finally { await context.close(); await standIn.close(); await site.close(); }
}));

test('in Chrome, after the person\'s Continue the extension fills step 2, and the confirmation after their Submit marks the job', CAP, clocked(TEST_MS, async () => {
  const events = [], asks = [];
  const app = await startRealExtension({allowAllSites: true, offline: true, contact: CONTACT, onCleanup: onHang, answer: {'/extension/page-kind': () => ({role: 'form', kind: 'form', botCheck: false, by: 'ai'}), '/extension/event': body => { events.push(JSON.parse(body).type); return {ok: true}; },
    '/extension/confirmation': body => { const ask = JSON.parse(body), confirmation = /Thank you for your application/.test(JSON.stringify(ask)); asks.push({confirmation, job: ask.job, session: ask.session}); return {ok: true, confirmation, error: ''}; }}});
  try {
    const got = {sent: 0};
    await app.context.route(`https://${HOST}/**`, route => (route.request().url().endsWith('/sent') ? (got.sent++, route.fulfill({status: 200, body: 'ok'})) : route.fulfill({status: 200, contentType: 'text/html', body: /step=2/.test(route.request().url()) ? SECOND : SUBMITS})));
    const tab = await app.context.newPage(), url = JOB('chrome');
    await tab.goto(`${url}#jobpilotto-fill=chrome01`);
    const value = id => tab.evaluate(name => document.getElementById(name)?.value || '', id);
    const filled = async (id, what) => { const {value: seen} = await pollUntil(() => value(id), text => !!text, {capMs: capOf(30000), log: () => {}}); assert.ok(seen, what); return seen; };
    await filled('email', 'step 1 was filled');
    await pollUntil(() => tab.evaluate(() => /"state":"done"/.test(document.documentElement.dataset.jobpilottoFill || '')), done => done, {capMs: capOf(20000), log: () => {}});
    await tab.click('button[type=submit]');
    assert.match(await filled('phone', 'step 2 was filled after the person\'s Continue'), /79/);
    for (const id of ['contract_first', 'contract_email']) if (!await value(id)) await tab.fill(`#${id}`, id === 'contract_first' ? 'Test' : 'test.candidate@example.com');
    await tab.waitForTimeout(1500);   // the fill's last touches, as a person reads it before Submit
    await tab.click('button[type=submit]');
    await pollUntil(async () => asks.at(-1)?.confirmation === true, yes => yes, {capMs: capOf(25000), log: () => {}});
    if (asks.at(-1)?.confirmation !== true) {   // what the extension decided, in order (made-up data only; its lines carry host and path, never a query)
      const lines = await app.context.serviceWorkers()[0].evaluate(async () => ((await chrome.storage.local.get('jp-decisions'))['jp-decisions'] || []).slice(-60));
      console.log(`no confirmation; sent ${got.sent}; asks ${JSON.stringify(asks.map(ask => ask.confirmation))}; decisions:\n${lines.map(line => JSON.stringify(line)).join('\n')}`);
    }
    assert.deepEqual([asks[0].confirmation, asks.at(-1)], [false, {confirmation: true, job: asks[0].job, session: 'chrome01'}], 'the step was no confirmation, the end was, for the same job');
    const marked = () => app.context.serviceWorkers()[0].evaluate(async () => ((await chrome.storage.local.get('jp-decisions'))['jp-decisions'] || []).some(({text}) => text === 'marked Applied'));
    assert.ok((await pollUntil(marked, yes => yes, {capMs: capOf(10000), log: () => {}})).value, 'the extension heard the job is marked Applied');
    assert.equal(got.sent, 1);
    assert.equal(asks[0].job, url);
    assert.ok(events.includes('submit-pressed') && !events.includes('submit-refused'), 'the presses were told, and no page refused one');
    await app.assertIsolated();
  } finally { await app.close(); }
}));
