// Integration test (extension layer): the person does a site's check on the held page, and the same tab is filled on by itself (owner, 21 Dec 2026, via coordinator 27: "we should do all the things
// (even solving a captcha) within app … We just want to continue/resume until we get it done").
// Real: the extension as the app copies it for its hidden browser (owned), a headless Chromium, the app's controller and store. Stood in: the engine's store (in memory), the fictional employer's pages, whose
// check is a plain button this test presses as the person, and the AI, which answers from each page's own truth. Nothing here solves a real check, reaches a network or sends.
/* global document */
import assert from 'node:assert/strict';
import {rmSync} from 'node:fs';
import {after, before, test} from 'node:test';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {createBackgroundApplyController} from '../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../lib/background-apply-store.js';
import {KIT_SECTION} from '../../lib/store/kit-section.js';
import {openNightBrowser} from '../../ready-fill/night-browser.mjs';
import {createStandIn} from '../../ready-fill/stand-in.mjs';

const CAP_MS = 90000;   // hang guard only: each stage takes seconds
const OWNER = 'stand-in-owner', NOW = Date.parse('2026-12-21T10:00:00Z'), HOST = 'https://jobs.example.test';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n').toString('base64');
const field = (id, label, type = 'text') => `<p><label for="${id}">${label} *</label> <input id="${id}" name="${id}" type="${type}" required></p>`;
const page = (title, body) => `<!doctype html><html lang="en"><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;
// A check inside the form, in the shape those widgets have: a frame beside a hidden answer box, filled once the person did it.
const WIDGET = `<div><iframe srcdoc="<p>I am a person</p>" width="300" height="70"></iframe><textarea name="example-captcha-response" style="display:none"></textarea></div>`;   // words-ok: the fixture's own widget
const form = extra => page('Apply for Analyst', `<form method="post">${field('first_name', 'First name')}${field('last_name', 'Last name')}${field('email', 'Email', 'email')}
<p><label for="resume">Resume *</label> <input id="resume" name="resume" type="file" required></p>${extra}<button type="submit">Submit Application</button></form>`);
const door = (title, button, to) => page(title, `<button type="button" onclick="location.href='${to}'">${button}</button>`);
// A check that stays, then changes as a timed-out one does: a new frame and its own "Try again" (A111, met live on 0.9.85: our cover lay over it and the press gave no answer).
const STALLED = page('Just making sure', `<form><p><label for="q">Email *</label> <input id="q" name="q" type="email" required></p><p><label for="n">Full name *</label> <input id="n" name="n" required></p><p><label for="p">Phone *</label> <input id="p" name="p" type="tel" required></p><p><label for="c">City *</label> <input id="c" name="c" required></p></form><button type="button">Apply Now</button><p id="said">Verifying</p><script>setTimeout(() => { document.body.insertAdjacentHTML('beforeend', '<iframe srcdoc="<p>I am a person</p>" width="300" height="70"></iframe><button type="button" id="again">Try again</button>');
document.getElementById('again').onclick = () => { document.getElementById('said').textContent = 'answered'; }; }, 4000);</script>`);
/** path -> its page. A door's button leads on, as the site does once the person passed. */
const PAGES = {'/front': door('Just making sure', 'I am a person', '/front-form'), '/front-form': form(''), '/inside': form(WIDGET), '/stalled': STALLED, '/again': door('Just making sure', 'I am a person', '/again-2'), '/again-2': door('Once more', 'I am a person', '/front-form')};
// A check the site takes away in place: no new page, nothing for the automatic look to see. "Check again" is what goes on (the owner's promise, A111).
PAGES['/inplace'] = form('<div id="wall"><p>Are you there?</p><button type="button" onclick="this.parentNode.remove()">I am a person</button></div>');
PAGES['/polled'] = PAGES['/inplace'];   // its own session for the step that polls mid-pass
const CHECKS = new Set(['/front', '/again', '/again-2', '/stalled']), pathOf = url => new URL(url).pathname;

let standIn, context, worker, profile, app;
const posts = [], told = [];   // told: what the extension reported and the app's answer, the evidence a red prints

function world(path) {
  const url = `${HOST}${path}`, row = {id: `app-${path}`, url, stage: 'Kit ready'}, sections = new Map([[KIT_SECTION, '```json\n{"eligible": true, "answers": []}\n```']]), records = new Map(), logged = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'applications' && ['get', 'update'].includes(method)) return row;
    if (entity === 'events') return method === 'list' ? [] : {id: 'e1', ...args};
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(each => each.url === u && !each.outcome).pop() || null, record: id => records.get(id) || null,
    report: () => {}, remove: id => records.delete(id), startForm: given => (records.set(given.id, {...given, kind: 'form', status: 'running', outcome: ''}), records.get(given.id))};
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => `attempt-${path}`});
  const browser = {ready: () => true, start: async () => ({owner: OWNER}), closeSession: async () => true, wake: () => {}, sessionsWithPage: async ids => new Set(ids)};
  const controller = createBackgroundApplyController({}, {store, now: () => NOW, uuid: () => `chk${path.replace(/\W/g, '')}abcdefgh`, terminals, started: NOW - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: (_, words) => logged.push(words),
    config: () => ({mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'confirmed-1', auto: {waitMin: 5}}), browser, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {controller, store, url, logged: () => logged.filter(line => line.startsWith('check:'))};
}

before(async () => {
  // The judge answers from the page: a check inside the form that is not done yet is the person's.
  const judge = async body => {
    if (body?.phase !== 'form' || !body.background) return {};
    const live = context.pages().find(each => each.url().split('#')[0] === String(body.sketch?.url || '').split('#')[0]);
    const open = !!live && await live.evaluate(() => [...document.querySelectorAll('textarea[name$="captcha-response"]')].some(box => !box.value));   // words-ok: the fixture's own widget
    const answer = {answer: open ? 'needs_person' : 'ready', needs: '', needsKind: '', botCheck: open, loginWall: false, accountCreation: false, step: 'final', nextControl: '', submitControl: 'Submit Application', confidence: 0.95, blockedKind: ''};
    return {ok: true, ...answer, background: await app.controller.judgment(body, answer)};
  };
  const walled = async url => ['/inplace', '/polled'].includes(pathOf(url)) && await context.pages().find(each => pathOf(each.url()) === pathOf(url)).locator('#wall').count() > 0;
  const pageKind = async body => (CHECKS.has(pathOf(body.url)) || await walled(body.url) ? {role: 'no-form', kind: pathOf(body.url) === '/stalled' ? 'posting' : 'other', botCheck: true, by: 'ai'} : {role: 'form', kind: 'form', botCheck: false, by: 'ai'});
  const background = async body => {
    const reply = await app.controller.handle(body);
    if (body?.action === 'check-passed') await app.beforeAnswer?.();
    if (body?.action !== 'poll') told.push({action: body?.action, reason: body?.reason, solved: body?.solved, reply: reply?.ok});
    return reply;
  };
  const jobs = Object.keys(PAGES).map(path => ({id: path.slice(1), url: `${HOST}${path}`, title: 'Analyst', company: 'Lakeside Payments', kit: {answers: []}, cv: PDF, letterPdf: ''}));
  standIn = await createStandIn({contact: CONTACT, jobs}, {answer: () => ({answers: [], usd: 0}), background, pageKind, routes: {'/extension/account-judge': judge}});
  ({context, worker, profile} = await openNightBrowser({chromium, standIn, extensionDir: EXTENSION_DIR, owned: true, storage: {backgroundOwner: OWNER}}));
  await context.route(`${HOST}/**`, route => {   // the fictional employer: nothing reaches a network
    if (route.request().method() === 'POST') posts.push(route.request().url());
    return route.fulfill({contentType: 'text/html; charset=utf-8', body: PAGES[pathOf(route.request().url())] || page('Not found', '')});
  });
});

after(async () => {
  await context?.close();
  await standIn?.close();
  if (profile) rmSync(profile, {recursive: true, force: true});
});

const poll = () => worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
/** Polls as the app's alarm does until the stored run is as `accepts` says. A hang says the last state read. */
async function settled(job, accepts, what) {
  at(what);
  let state = null;
  for (const stop = Date.now() + capOf(CAP_MS); Date.now() < stop;) {
    state = await job.store.read(job.url);
    if (state && accepts(state)) return state;
    await poll();
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`${what}: last state ${JSON.stringify(state && {state: state.state, reason: state.reason, check: state.check})}; told: ${JSON.stringify(told.slice(-6))}; extension log: ${JSON.stringify(await sessionLog(state?.session))}`);
}
// Why (22 Dec 2026, main red, run 50911593582, via coordinator 27): the red said what the app was told, never which way the extension went; its own lines for this session (extension/log.js) name it.
/** The extension's last log lines for `session`, text only (the fixture's own words). */
async function sessionLog(session) {
  const lines = await worker.evaluate(async () => (await globalThis.chrome.storage.local.get('jp-decisions'))['jp-decisions'] || []).catch(() => []);
  return lines.filter(line => !session || line.fields?.session === session).slice(-30).map(line => `${line.text} ${JSON.stringify(line.fields || {}).replace(/"session":"[^"]*",?/, "")}`);
}
/** Starts the job and waits until it is held for `reason`. -> {job, held, tab}. */
async function heldAt(path, reason) {
  onHang(() => context?.close()); onHang(() => standIn?.close());
  told.length = 0;
  const job = app = world(path), queued = await job.controller.enqueue([{url: job.url, title: 'Analyst', company: 'Lakeside Payments'}], 'auto');
  assert.equal(queued.ok, true, queued.error);
  const held = await settled(job, state => state.reason === reason, `held: ${reason}`);
  return {job, held, tab: context.pages().find(each => pathOf(each.url()) === path)};
}
const READY = state => state.state === 'ready_for_review';
async function filledAndWaiting(job, held, tab) {
  const ready = await settled(job, READY, 'filled, waiting for the person\'s own Submit');
  assert.deepEqual([ready.session, ready.mode], [held.session, 'fill'], 'the same application; after a check it is never sent by itself');
  assert.deepEqual([await tab.locator('#first_name').inputValue(), await tab.locator('#resume').evaluate(input => input.files.length)], [CONTACT.first_name, 1], 'the same tab, filled');
  assert.deepEqual(posts, [], 'nothing was sent');
}
const CLOCK = {timeout: CAP_MS + 30000};

test('a check in front of the form: once the person passed it, the same tab is filled', CLOCK, clocked(CAP_MS + 15000, async () => {
  const {job, held, tab} = await heldAt('/front', 'captcha_preflight');   // words-ok: our own hand-off reason id
  await poll();
  assert.equal((await job.store.read(job.url)).manualOverride, true, 'nothing goes on while the check stands');
  await tab.getByRole('button', {name: 'I am a person'}).click();
  await filledAndWaiting(job, held, tab);
  assert.deepEqual(job.logged(), ['check: no longer on the page, the fill goes on', 'check: accepted, the filling went on']);
}));

test('a check inside a filled form: once it shows as done, the form is ready, and nothing is typed again', CLOCK, clocked(CAP_MS + 15000, async () => {
  const {job, held, tab} = await heldAt('/inside', 'captcha_runtime');   // words-ok: our own hand-off reason id
  await tab.locator('#last_name').fill('Edited-By-Hand');
  await tab.evaluate(() => { globalThis.__written = []; document.addEventListener('input', event => globalThis.__written.push(event.target.id), true); });
  await tab.evaluate(() => { document.querySelector('textarea').value = 'done by the person'; });
  await filledAndWaiting(job, held, tab);
  assert.deepEqual([await tab.locator('#last_name').inputValue(), await tab.evaluate(() => globalThis.__written)], ['Edited-By-Hand', []]);
  // The form is the person's now: our cover is gone, so their keys reach it (review on #5112).
  // Wait for the cover to go by what it does (the person's key reaches the field), never a fixed time (27, A148).
  for (let tries = 0; tries < 40 && (await tab.locator('#last_name').inputValue()) !== 'Edited-By-Hand!'; tries++) {
    await tab.locator('#last_name').press('End');
    await tab.keyboard.type('!');
    if ((await tab.locator('#last_name').inputValue()) !== 'Edited-By-Hand!') await tab.evaluate(() => new Promise(resolve => setTimeout(resolve, 100)));   // clock: relative the page's own timer, not our test clock
  }
  assert.equal(await tab.locator('#last_name').inputValue(), 'Edited-By-Hand!');
  assert.deepEqual(job.logged(), ['check: solved by the person, the fill goes on', 'check: accepted, the filling went on']);
}));

test('a site that asks again: counted, never called solved, still the person\'s; the next pass goes on', CLOCK, clocked(CAP_MS + 15000, async () => {
  const {job, held, tab} = await heldAt('/again', 'captcha_preflight');   // words-ok: our own hand-off reason id
  // Their click reaches the page through the app's live view, which says so to the extension first (lib/live-view-handlers.js onPerson): a page nobody acted before is not "asked again".
  await worker.evaluate(session => globalThis.__jobPilottoBackgroundSessions.checkTried(session, {acted: true}), held.session);
  await tab.getByRole('button', {name: 'I am a person'}).click();
  const again = await settled(job, state => state.check?.again === 1, 'asked again');
  assert.deepEqual([again.manualOverride, again.check.solved, again.reason], [true, false, 'captcha_preflight']);   // words-ok: our own hand-off reason id
  await tab.getByRole('button', {name: 'I am a person'}).click();
  await filledAndWaiting(job, held, tab);
}));

// Why (22 Dec 2026, A200; main red, run 51055911216): a poll that came between the app taking the pass and the extension lifting its own hold got the job back as `resumed`, which the extension refused as
// "still at the check": a solved check was held for good, "asked again". Played here by polling before the pass is answered.
test('a poll that lands while the pass is being taken: the solved check goes on, never held again', CLOCK, clocked(CAP_MS + 15000, async () => {
  const {job, held, tab} = await heldAt('/polled', 'captcha_preflight');   // words-ok: our own hand-off reason id
  job.beforeAnswer = async () => { job.beforeAnswer = null; await poll(); };
  await tab.getByRole('button', {name: 'I am a person'}).click();
  await tab.locator('#jobadabra-review-host .verify .v-again').click();
  await filledAndWaiting(job, held, tab);
  assert.deepEqual(told.map(each => each.action).filter(action => action === 'manual'), ['manual'], 'one hand-over: the first');
  assert.match((await sessionLog(held.session)).join('\n'), /a start waits: the pass of its check is being taken/, 'the start that came in between was left for the next poll');
}));

test('a check that stays and then offers "Try again": our cover is not over it, and every press answers at once', CLOCK, clocked(CAP_MS + 15000, async () => {
  const {tab} = await heldAt('/stalled', 'captcha_preflight');   // words-ok: our own hand-off reason id
  await tab.locator('#again').waitFor();
  const seen = [];
  for (let look = 0; look < 8; look++) { await poll(); seen.push(await tab.locator('#jobadabra-fill-overlay').count()); await new Promise(resolve => setTimeout(resolve, 1000)); }
  assert.deepEqual(seen, seen.map(() => 0), 'our cover came back over the check');
  // Ours says what waits for them, not that we are still at work (the live card said "Apply button detected. Redirecting…" over the check).
  const card = () => tab.evaluate(() => document.getElementById('jobadabra-review-host')?.shadowRoot?.querySelector('.progress-line b')?.textContent || '');
  await tab.waitForFunction(() => /check/i.test(document.getElementById('jobadabra-review-host')?.shadowRoot?.querySelector('.progress-line b')?.textContent || ''), null, {timeout: 8000});
  assert.equal(await card(), 'Needs you: Solve this site’s check');
  assert.equal(await tab.evaluate(() => document.getElementById('jobadabra-review-host').shadowRoot.querySelector('.verify .v-show').checkVisibility()), false, '"Show on form" flashed a field that is not the check');
  await tab.locator('#again').click();
  assert.equal(await tab.locator('#said').textContent(), 'answered', 'the press was swallowed');
}));

test('"Check again": while the check stands it answers and still says so; once solved it fills the same form on, in the same application', CLOCK, clocked(CAP_MS + 15000, async () => {
  const {job, held, tab} = await heldAt('/inplace', 'captcha_preflight');   // words-ok: our own hand-off reason id
  const card = () => tab.evaluate(() => document.getElementById('jobadabra-review-host')?.shadowRoot?.querySelector('.progress-line b')?.textContent || '');
  const again = tab.locator('#jobadabra-review-host .verify .v-again'), says = /Solve this site’s check/;
  const waits = () => card().then(text => says.test(text));
  await tab.waitForFunction(() => /check/i.test(document.getElementById('jobadabra-review-host')?.shadowRoot?.querySelector('.progress-line b')?.textContent || ''));
  await again.click();
  await again.waitFor({state: 'visible'});   // it answered and is offered again
  await tab.waitForTimeout(1500);
  assert.deepEqual([await waits(), await tab.locator('#first_name').inputValue(), (await job.store.read(job.url)).reason], [true, '', 'captcha_preflight'], 'the check stands: still said, nothing typed behind it');   // words-ok: our own hand-off reason id
  await tab.getByRole('button', {name: 'I am a person'}).click();
  await again.click();
  await filledAndWaiting(job, held, tab);
  // Why (22 Dec 2026, A200): a solved check was held again and no line said which look or read did it; these do, in the app's log too.
  const lines = (await sessionLog(held.session)).join('\n');
  assert.match(lines, /check: looked again \{[^\n]*"by":"press"[^\n]*"saw":"wall"/, 'the press on the standing check');
  assert.match(lines, /the check is behind us: the fill goes on \{[^\n]*"by":"press"/, 'who asked for the pass');
  await again.waitFor({state: 'hidden', timeout: 1500});   // the check's block goes with the check
  assert.equal(await waits(), false);
}));
