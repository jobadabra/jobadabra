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
import {liveCard} from '../../renderer/live-card.js';

const CAP_MS = 120000;   // hang guard only: the extension's own watch of a press takes 20 s
const OWNER = 'stand-in-owner', HOST = 'https://jobs.example.test', CHECK = 'https://check.example.org/', SUBMIT = 'Submit Application';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n').toString('base64');
const field = (id, label, type = 'text') => `<p><label for="${id}">${label} *</label> <input id="${id}" name="${id}" type="${type}" required></p>`;
const page = (title, body) => `<!doctype html><html lang="en"><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;
// Submit draws the check over the form; the check's word lets that same submit go on to the site's receipt.
const FORM = page('Apply for Analyst', `<form id="form">${field('first_name', 'First name')}${field('last_name', 'Last name')}${field('email', 'Email', 'email')}
<p><label for="resume">Resume *</label> <input id="resume" name="resume" type="file" required></p><button type="submit">${SUBMIT}</button></form>
<script>document.getElementById('form').addEventListener('submit', event => { event.preventDefault(); const frame = document.createElement('iframe');
  frame.src = '${CHECK}'; frame.style = 'position:absolute;left:40px;top:40px;width:400px;height:300px;z-index:2000000000;border:0;background:#fff'; document.body.append(frame); });
addEventListener('message', event => { if (event.origin === '${CHECK.slice(0, -1)}' && event.data === 'passed') location.href = '/thanks'; });</script>`);
const CHECK_PAGE = '<!doctype html><title>check</title><body style="margin:0"><button style="width:400px;height:300px" onclick="parent.postMessage(\'passed\', \'*\')">I am a person</button></body>';
const THANKS = page('Thank you', '<p>We received your application.</p>');

let standIn, context, profile, worker, job;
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
  const controller = createBackgroundApplyController({}, {store, uuid: () => 'checkaftersubmit1', terminals, started: Date.now() - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},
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
  await context.route(/example\.(test|org)/, route => {   // the fictional employer and the check's own site: nothing reaches a network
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
/** The live view on `tab`, as the drawer wires it: a press goes in only when the card of the application takes it. */
async function liveOn(tab) {
  let input = () => {};
  await attachLive({send: () => {}, onMessage: fn => { input = fn; }, onClose: () => {}}, await context.newCDPSession(tab));
  return async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) if (liveCard(job.background()).input) input({t: 'mouse', type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1});
  };
}

test('a check in another site\'s frame after Submit: the person\'s click in the live view reaches it, and the site\'s receipt makes it Sent', {timeout: CAP_MS + 30000}, clocked(CAP_MS + 15000, async () => {
  onHang(() => context?.close()); onHang(() => standIn?.close());
  job = world();
  assert.equal((await job.controller.enqueue([{url: job.url, title: 'Analyst', company: 'Lakeside Payments'}], 'fill')).ok, true);
  await until('filled, waiting for Submit', () => job.background().state === 'ready_for_review');
  const tab = context.pages().find(each => each.url().startsWith(job.url)), cdp = await context.newCDPSession(tab), click = await liveOn(tab);
  assert.equal((await job.controller.submitControl('checkaftersubmit1', () => pressText(cdp, SUBMIT))).ok, true, 'the person\'s Submit in the drawer');
  await until('no confirmation came', () => job.background().reason === 'submission_outcome_unknown');   // words-ok: our own hand-off reason id
  assert.deepEqual([tab.frames().length, await tab.title()], [2, 'Apply for Analyst'], 'the check stands over the form');
  await click(240, 190);
  await until('the site went on after the check', async () => await tab.title() === 'Thank you');
  await until('the receipt was read', () => job.marked.length === 1);
  assert.deepEqual([job.background().state, job.events.length], ['receipt_confirmed', 1], 'Sent, on the one press');
}));
