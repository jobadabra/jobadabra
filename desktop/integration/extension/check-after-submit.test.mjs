// Integration test (extension layer): the site asks for its check after the Submit press, in another site's frame over the form, and the person's click in the live view reaches it.
// Why (owner, 21 Dec 2026, live on 0.9.81: "I cannot click, cannot solve the captcha in this live preview"): the drawer dropped every press once Submit was pressed and no confirmation had come.
// Real: the extension as the app copies it for its hidden browser (owned), a headless Chromium, the app's controller, store, drawer card and live view. Stood in: the engine's store (in memory), the fictional
// employer and its check (a plain button on another site), and the AI, which answers from each page's own truth. Nothing here solves a real check, reaches a network or sends to anyone.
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
import {judgeConfirmation} from '../../lib/server-pages.js';
import {KIT_SECTION} from '../../lib/store/kit-section.js';
import {attachLive, pressText} from '../../ready-fill/live.mjs';
import {openNightBrowser} from '../../ready-fill/night-browser.mjs';
import {createStandIn} from '../../ready-fill/stand-in.mjs';
import {keyMessage, liveCard} from '../../renderer/live-card.js';

const CAP_MS = 60000;   // hang guard only, for one wait: a fill took 41 s on a busy Mac (21 Dec 2026), and the extension's own watch of a press takes 20 s
const OWNER = 'stand-in-owner', HOST = 'https://jobs.example.test', CHECK = 'https://check.example.org/', SUBMIT = 'Submit Application';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n').toString('base64');
const field = (id, label, type = 'text') => `<p><label for="${id}">${label} *</label> <input id="${id}" name="${id}" type="${type}" required></p>`;
const page = (title, body) => `<!doctype html><html lang="en"><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;
// Submit draws the check over the form; the check's word lets that same submit go on to the site's receipt.
const FORM = page('Apply for Analyst', `<form id="form">${field('first_name', 'First name')}${field('last_name', 'Last name')}${field('email', 'Email', 'email')}
<p><label for="resume">Resume *</label> <input id="resume" name="resume" type="file" required></p><button type="submit">${SUBMIT}</button></form><div style="height:3000px"></div>
<script>document.getElementById('form').addEventListener('submit', event => { event.preventDefault(); const frame = document.createElement('iframe');
  frame.src = '${CHECK}'; frame.style = 'position:absolute;left:40px;top:40px;width:400px;height:300px;z-index:2000000000;border:0;background:#fff'; document.body.append(frame); });
addEventListener('message', event => { if (event.origin === '${CHECK.slice(0, -1)}' && event.data === 'passed') location.href = '/thanks'; });</script>`);
const CHECK_PAGE = `<!doctype html><title>check</title><body style="margin:0"><input id="typed" style="width:400px;height:60px;box-sizing:border-box">
<button style="position:absolute;left:0;top:100px;width:400px;height:200px" onclick="parent.postMessage('passed', '*')">I am a person</button></body>`;
const THANKS = page('Thank you', '<p>We received your application.</p>');

let standIn, context, profile, worker, job;
// The check's page is held until its frame stands over the form: a frame is there before its page is (main went red on it, 23 Dec 2026).
let arrive;
const checkPageArrives = new Promise(resolve => { arrive = resolve; });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function world() {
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
  const controller = createBackgroundApplyController({}, {store, uuid: () => 'check123', terminals, started: Date.now() - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},   // clock: relative the app started just before this test's own presses
    config: () => ({mode: 'fill', chosenAt: 'c1'}), browser, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {controller, store, url, terminals, events, marked: [], background: () => terminals.list()[0]?.background || {}};
}

before(async () => {
  const judge = async body => {
    if (body?.phase !== 'form' || !body.background) return {};
    const answer = {answer: 'ready', needs: '', needsKind: '', botCheck: false, loginWall: false, accountCreation: false, step: 'final', nextControl: '', submitControl: SUBMIT, confidence: 0.95, blockedKind: ''};
    return {ok: true, ...answer, background: await job.controller.judgment(body, answer)};
  };
  const confirmation = body => judgeConfirmation({}, body, {client: null, background: job.controller, sessions: job.terminals, mark: async url => { job.marked.push(url); return {ok: true}; },
    judge: async (_client, seen) => ({confirmation: /received your application/.test(seen.text), botCheck: false, host: 'jobs.example.test', path: '', inputs: seen.inputs})});
  standIn = await createStandIn({contact: CONTACT, jobs: [{id: 'form', url: `${HOST}/form`, title: 'Analyst', company: 'Lakeside Payments', kit: {answers: []}, cv: PDF, letterPdf: ''}]},
    {answer: () => ({answers: [], usd: 0}), background: body => job.controller.handle(body), pageKind: () => ({role: 'form', kind: 'form', botCheck: false, by: 'ai'}), routes: {'/extension/account-judge': judge, '/extension/confirmation': confirmation}});
  ({context, worker, profile} = await openNightBrowser({chromium, standIn, extensionDir: EXTENSION_DIR, owned: true, extraArgs: ['--site-per-process'], storage: {backgroundOwner: OWNER}}));
  await context.route(url => [HOST, new URL(CHECK).origin].includes(url.origin), async route => {   // the fictional employer and the check's own site: nothing reaches a network
    if (new URL(route.request().url()).origin === new URL(CHECK).origin) await checkPageArrives;
    const url = new URL(route.request().url());
    return route.fulfill({contentType: 'text/html; charset=utf-8', body: url.origin === new URL(CHECK).origin ? CHECK_PAGE : url.pathname === '/thanks' ? THANKS : FORM});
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
/** The live view on `tab`, as the drawer wires it (renderer/pages/live-stage.js): the mouse, the wheel and the keys go in only while the application's card takes them. */
async function liveOn(tab) {
  let input = () => {};
  await attachLive({send: () => {}, onMessage: fn => { input = fn; }, onClose: () => {}}, await context.newCDPSession(tab));
  const send = message => { if (liveCard(job.background()).input) input(message); };
  return {
    move: (x, y) => send({t: 'mouse', type: 'mouseMoved', x, y}),
    click: (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) send({t: 'mouse', type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1}); },
    wheel: deltaY => send({t: 'mouse', type: 'mouseWheel', x: 700, y: 300, deltaX: 0, deltaY}),
    key: key => { send(keyMessage({key, keyCode: key.toUpperCase().charCodeAt(0)})); send(keyMessage({key, keyCode: key.toUpperCase().charCodeAt(0)}, true)); },
  };
}

// Not covered here: the drawer moving to Sent by itself once the site gave its receipt. The app reads the page no more after its verdict (plan: the next PR of docs/superpowers/plans/2026-12-20-continue-an-application.md).
test('a check in another site\'s frame after Submit: the person\'s clicks, wheel and keys reach it before and after "no confirmation came back", under nothing of ours', {timeout: 3 * CAP_MS + 20000}, clocked(3 * CAP_MS, async () => {
  onHang(() => context?.close()); onHang(() => standIn?.close());
  job = world();
  assert.equal((await job.controller.enqueue([{url: job.url, title: 'Analyst', company: 'Lakeside Payments'}], 'fill')).ok, true);
  await until('filled, waiting for Submit', () => job.background().state === 'ready_for_review');
  const tab = context.pages().find(each => each.url().startsWith(job.url)), cdp = await context.newCDPSession(tab), hand = await liveOn(tab);
  assert.equal((await job.controller.submitControl('check123', () => pressText(cdp, SUBMIT))).ok, true, 'the person\'s Submit in the drawer');
  await until('the check stands over the form', () => tab.frames().length === 2);
  arrive();
  const check = tab.frames()[1], typed = () => check.evaluate(() => document.getElementById('typed').value), scrolled = () => tab.evaluate(() => document.scrollingElement.scrollTop);
  // The person's three ways in: a click into the check's box and a key in it, then the wheel down and up again.
  const works = async (when, key, value) => {
    // A person clicks a box they see. Chrome can send input to another site's frame only once that frame is drawn: a move, which presses nothing, shows it has.
    await check.locator('#typed').waitFor();
    await until(`${when}: the pointer is over the check's box`, () => { hand.move(240, 70); return check.evaluate(() => document.getElementById('typed').matches(':hover')); });
    hand.click(240, 70);
    await until(`${when}: the click is in the check's box`, () => check.evaluate(() => document.activeElement?.id === 'typed'));
    hand.key(key);
    await until(`${when}: the key is in the check's box`, async () => await typed() === value);
    // Many steps, as a real wheel sends them: Chrome may drop the first one right after a click (one run in five, 21 Dec 2026). A wheel that never arrives still fails here.
    await until(`${when}: the page scrolled`, async () => { hand.wheel(120); return await scrolled() > 0; });
    await until(`${when}: the page scrolled back`, async () => { hand.wheel(-600); return await scrolled() === 0; });
  };
  await works('before the verdict', 'a', 'a');
  await until('the app was told of the check', () => liveCard(job.background()).kind === 'check');   // told a moment after the press, not before the person's first click (A148)
  assert.equal(liveCard(job.background()).kind, 'check', 'the first round ran with the card asking for the check (A148), before any verdict about the Send');
  // While the check stands over the page the verdict waits (extension/check-over.js): past the watch's own 20 s nothing is said.
  const {submittedAt} = await job.store.read(job.url);
  await until('25 s after the press', () => Date.now() - submittedAt > 25_000);
  assert.deepEqual([liveCard(job.background()).kind, job.background().reason], ['check', 'captcha_runtime'], 'no verdict about the Send while the check is open: the card is the check\'s');   // words-ok: our own hand-off reason id
  // A frame below the size the read counts stands for a check the page's own read does not see: the app was told of the check while it was big enough, so the card stays the check's and the person's input still reaches it.
  await tab.evaluate(() => { document.querySelector('iframe').style.width = '249px'; });
  await sleep(3000);
  await works('after the frame shrank', 'b', 'ab');
  const {attempt} = await job.store.read(job.url);
  hand.click(240, 240);
  await until('the site went on after the check', async () => await tab.title() === 'Thank you');
  const after = await job.store.read(job.url);
  assert.equal(after.attempt, attempt, 'the one attempt stays used: nothing of ours pressed again');
}));
