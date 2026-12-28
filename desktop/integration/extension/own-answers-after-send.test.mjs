// Guard: data — what the person typed in the live view is in the saved knowledge after the app's own Send, and what our fill typed is not.
// Why (A334, owner, 24 Dec 2026: "I answered this questions so many times. Why this knowledge it's not being saved on my profile ?"): only the person's own Submit press taught anything, and the sent form was deleted with their answers.
// Real: the extension in a headless Chromium, the app's controller, store states, live view with real keys, kept forms, waiting list, the check of a learned answer and the answers page. Stood in: the engine's store, the fictional employer and
// the AI (a fixed word per page; every answer a topic of its own). Nothing reaches a network or sends to anyone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {createBackgroundApplyController} from '../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../lib/background-apply-store.js';
import {createFormKeeper} from '../../lib/kept-forms-keeper.js';
import {keptFormsFor} from '../../lib/kept-forms.js';
import {judgeWaiting} from '../../lib/learn-later.js';
import {judgeConfirmation} from '../../lib/server-pages.js';
import {createStorage} from '../../lib/storage.js';
import {KIT_SECTION} from '../../lib/store/kit-section.js';
import {openStore} from '../../lib/store/index.js';
import {list as waitingOf} from '../../lib/waiting-answers.js';
import {attachLive, handoffOf, pressText} from '../../ready-fill/live.mjs';
import {keyMessage} from '../../renderer/live-card.js';
import {openNightBrowser} from '../../ready-fill/night-browser.mjs';
import {createStandIn} from '../../ready-fill/stand-in.mjs';

const CAP_MS = 60000;   // hang guard only, for one wait
const OWNER = 'stand-in-owner', HOST = 'https://jobs.example.test', SUBMIT = 'Submit Application', ASKED = 'Years of experience with Linux', TYPED = 'Ten years';
const field = (id, label, type = 'text', must = true) => `<p><label for="${id}">${label}${must ? ' *' : ''}</label> <input id="${id}" name="${id}" type="${type}"${must ? ' required' : ''}></p>`;
const page = (title, body) => `<!doctype html><html lang="en"><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;
const FORM = page('Apply for Analyst', `<form id="form">${field('first_name', 'First name')}${field('last_name', 'Last name')}${field('email', 'Email', 'email')}${field('linux', ASKED, 'text', false)}<button type="submit">${SUBMIT}</button></form>
<script>document.getElementById('form').addEventListener('submit', event => { event.preventDefault(); location.href = '/thanks'; });</script>`);
const THANKS = page('Thank you', '<p>We received your application.</p>');

let standIn, context, profile, worker, job;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function world() {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-own-send-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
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
  const store = createBackgroundApplyStore({}, {call}), forms = keptFormsFor(storage), tab = () => context.pages().find(each => each.url().startsWith(HOST));
  const read = async cdp => handoffOf(cdp, {edits: true}), keeper = createFormKeeper({kept: forms, page: async () => (tab() ? context.newCDPSession(tab()) : null), read, readEdit: read, send: async () => {}});
  const browser = {ready: () => true, start: async () => ({owner: OWNER}), closeSession: async () => true, wake: () => {}, sessionsWithPage: async ids => new Set(ids)};
  const controller = createBackgroundApplyController({}, {store, keeper, uuid: () => 'own123', terminals, started: Date.now() - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},   // clock: relative the app started just before this test's own presses
    config: () => ({mode: 'fill', chosenAt: 'c1'}), browser, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {controller, store, storage, forms, tab, url, terminals, background: () => terminals.list()[0]?.background || {}};
}

before(async () => {
  const judge = async body => {
    if (body?.phase !== 'form' || !body.background) return {};
    const answer = {answer: 'ready', needs: '', needsKind: '', botCheck: false, loginWall: false, accountCreation: false, step: 'final', nextControl: '', submitControl: SUBMIT, confidence: 0.95, blockedKind: ''};
    return {ok: true, ...answer, background: await job.controller.judgment(body, answer)};
  };
  const confirmation = body => judgeConfirmation({}, body, {client: null, background: job.controller, sessions: job.terminals, mark: async () => ({ok: true}),
    judge: async (_client, seen) => ({confirmation: /received your application/.test(seen.text), botCheck: false, host: 'jobs.example.test', path: '', inputs: seen.inputs})});
  standIn = await createStandIn({contact: CONTACT, jobs: [{id: 'form', url: `${HOST}/form`, title: 'Analyst', company: 'Lakeside Payments', kit: {answers: []}, cv: '', letterPdf: ''}]},
    {answer: () => ({answers: [], usd: 0}), background: body => job.controller.handle(body), pageKind: () => ({role: 'form', kind: 'form', botCheck: false, by: 'ai'}), routes: {'/extension/account-judge': judge, '/extension/confirmation': confirmation}});
  ({context, worker, profile} = await openNightBrowser({chromium, standIn, extensionDir: EXTENSION_DIR, owned: true, storage: {backgroundOwner: OWNER}}));
  await context.route(url => url.origin === HOST, route => route.fulfill({contentType: 'text/html; charset=utf-8', body: new URL(route.request().url()).pathname === '/thanks' ? THANKS : FORM}));
});

after(async () => {
  await context?.close();
  await standIn?.close();
  if (profile) fs.rmSync(profile, {recursive: true, force: true});
});

/** Polls as the app's alarm does until `seen()` holds; a hang says the last state. */
async function until(what, seen) {
  at(what);
  for (const stop = Date.now() + capOf(CAP_MS); Date.now() < stop;) {   // clock: relative a hang cap on this wait, not a time the test decides by
    if (await seen()) return;
    await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
    await sleep(200);
  }
  throw new Error(`${what}: last state ${JSON.stringify(await job.store.read(job.url))}`);
}

test('typed in the live view, sent by the app: the answer is saved for the next form, ours are not', {timeout: 3 * CAP_MS + 20000}, clocked(3 * CAP_MS, async () => {
  onHang(() => context?.close()); onHang(() => standIn?.close());
  job = world();
  assert.equal((await job.controller.enqueue([{url: job.url, title: 'Analyst', company: 'Lakeside Payments'}], 'fill')).ok, true);
  await until('filled, waiting for Submit', () => job.background().state === 'ready_for_review');
  const tab = job.tab(), cdp = await context.newCDPSession(tab);
  let input = () => {};
  await attachLive({send: () => {}, onMessage: fn => { input = fn; }, onClose: () => {}}, await context.newCDPSession(tab), {onEdited: () => { void job.controller.keepEdit('own123'); }});
  const box = await tab.locator('#linux').boundingBox();
  for (const type of ['mousePressed', 'mouseReleased']) input({t: 'mouse', type, x: box.x + 5, y: box.y + 5, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1});
  for (const key of TYPED) for (const up of [false, true]) input(keyMessage({key, keyCode: key.toUpperCase().charCodeAt(0)}, up));   // as the drawer sends them (renderer/live-card.js)
  await until('the edit is kept with the form', () => job.forms.read('own123')?.answers.some(each => each.label.startsWith(ASKED) && each.answer.value === TYPED));
  const kept = job.forms.read('own123').answers, mine = kept.filter(each => each.answer.mine === true).map(each => each.field);
  assert.ok(kept.length > mine.length, 'the form holds our own answers too');
  assert.deepEqual(mine, ['linux'], 'only what they typed is theirs');
  assert.equal((await job.controller.submitControl('own123', () => pressText(cdp, SUBMIT))).ok, true, 'the Send in the drawer');
  await until('the site confirmed', async () => (await job.store.read(job.url)).state === 'receipt_confirmed');
  await until('the sent form is dropped', () => !job.forms.read('own123'));
  assert.deepEqual(waitingOf(job.storage).map(each => each.value), [TYPED]);
  const client = {messages: {create: async request => {
    const body = String(request.messages[0].content);
    if (!body.includes('<answers>\n')) return {content: [{type: 'text', text: '{}'}]};
    const asked = JSON.parse(body.split('<answers>\n')[1].split('\n</answers>')[0]);
    return {content: [{type: 'text', text: JSON.stringify({verdicts: asked.map(each => ({label: each.label, verdict: 'new', topic: '', question: each.label, answer: each.value, key: ''}))})}]};
  }}};
  await judgeWaiting(job.storage, {client});
  const saved = (await openStore(job.storage).page('answers').outline()).map(block => block.text).join('\n');
  assert.match(saved, new RegExp(`${ASKED}.*: ${TYPED}`));
  assert.doesNotMatch(saved, new RegExp(CONTACT.email));
}));
