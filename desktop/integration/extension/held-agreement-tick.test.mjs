// Integration test (extension layer): the person ticks an agreement in the drawer, or picks several options of one question there (last tests; owner, 21 Dec 2026) (A01, C11; owner, 19 Dec 2026, asked via AskUserQuestion: "Tick in the drawer", for every agreement, "I certify" too).
// The box on the held page is empty until that press, in both modes; the tick goes in only while the page still shows the exact text the person read, and the run then goes on in that same page.
// Real: the extension as the app copies it for its hidden browser (owned), a headless Chromium, the app's controller, store and answer path (lib/held-answer.js). Stood in: the engine's store
// (kept in memory), the employer's page (a fictional form) and the form judge, which always says "ready": the open agreement itself must hold the job back, not the AI.
/* global chrome, document */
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
const TERMS = 'I certify that everything here is accurate, as the applicant terms ask.';
const pageWith = box => `<!doctype html><html lang="en"><head><title>Apply: Analyst</title></head><body><h1>Apply for Analyst</h1><form id="f" method="post">
${field('first_name', 'First name')}${field('last_name', 'Last name')}${field('email', 'Email', 'email')}<p><label for="resume">Resume *</label> <input id="resume" name="resume" type="file" required></p>
${box}<button type="submit">Submit Application</button></form></body></html>`;
const WORDS = 'I certify that everything here is accurate, as the <a href="https://jobs.example.test/terms">applicant terms</a> ask.';
const REAL = `<div id="terms"><input id="certify" name="certify" type="checkbox" required><label for="certify">${WORDS}</label></div>`;
// A box the site draws itself, with no input: it turns on at a click, as a person's click would.
const DRAWN = `<div id="terms"><div id="certify" role="checkbox" aria-checked="false" aria-required="true" aria-labelledby="words" tabindex="0" style="width:18px;height:18px;border:1px solid"></div><span id="words">${WORDS} *</span></div>
<script>document.getElementById('certify').addEventListener('click', event => event.target.setAttribute('aria-checked', String(event.target.getAttribute('aria-checked') !== 'true')));</script>`;
// A page that takes the tick off again by itself, a moment after it.
const UNDONE = `${REAL}<script>document.getElementById('certify').addEventListener('change', event => setTimeout(() => { event.target.checked = false; }, 100));</script>`;
const BOXES = {fill: REAL, auto: REAL, drawn: DRAWN, named: DRAWN.replace('<span id="words">', '<label id="words">').replace('*</span>', '*</label>'), undone: UNDONE};
// A question that takes several answers, as real checkboxes sharing a name; the other page takes two at most, and a third press is undone by the page itself.
const TOOLS = ['Excel', 'Python (pandas, NumPy)', 'SQL', 'Tableau'];
const SEVERAL = `<fieldset id="tools"><legend>Tools you use *</legend>${TOOLS.map((name, n) => `<label><input type="checkbox" name="tools" value="t${n}"> ${name}</label>`).join('')}</fieldset>`;
const AT_MOST_TWO = `${SEVERAL}<script>document.getElementById('tools').addEventListener('change', event => { if (document.querySelectorAll('[name=tools]:checked').length > 2) event.target.checked = false; });</script>`;
// An agreement asked as two options (A163, 22 Dec 2026, owner: "can't we just tick a checkbox, that will tick it on the headless browser?"): a required radio pair, neither chosen.
const CONSENT_OPTIONS = ['Yes, I consent to this.', 'No, I do not consent.'];
const CONSENT = `<fieldset id="privacy"><legend>Do you consent to the privacy notice? *</legend>${CONSENT_OPTIONS.map((name, n) => `<label><input type="radio" name="privacy" value="c${n}" required> ${name}</label>`).join('')}</fieldset>`;
Object.assign(BOXES, {several: SEVERAL, most: AT_MOST_TWO, consent: CONSENT, colour: CONSENT.replace('Do you consent to the privacy notice?', 'Which colour do you prefer?')});

let standIn, context, worker, profile, app;
const worlds = {}, reviews = [], posts = [], aiAsked = [], told = [];   // told: what the extension reported at each check and the app's answer, the evidence a red prints

/** The app for one job: the real controller and store over an engine store in memory; its hidden browser is this test's Chromium, reached through the extension's own entry. */
function world(id) {
  const mode = id.endsWith('auto') ? 'auto' : 'fill', url = urlOf(id), row = {id: `app-${id}`, url, stage: 'Kit ready'}, sections = new Map([[KIT_SECTION, '```json\n{"eligible": true, "answers": []}\n```']]), records = new Map();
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
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => `attempt-${id}`});
  let ids = 0;
  const config = () => ({mode, chosenAt: 'c1', ...(mode === 'auto' ? {autoConfirmedAt: 'confirmed-1', auto: {waitMin: 5}} : {})});
  const controller = createBackgroundApplyController({}, {store, now: () => NOW, uuid: () => `${id}${++ids}abcdefgh`, terminals, started: NOW - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},
    config, browser, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {controller, store, url, mode, item: async () => { const state = await store.read(url); return {...records.get(state.session), background: {...state, mode: state.mode}}; }};
}

/** The app's answer to one message of the extension, kept for a red's evidence. */
async function handled(body) {
  const reply = await app.controller.handle(body);
  if (body?.action !== 'poll') told.push({action: body?.action, reason: body?.reason, detail: body?.detail, requiredComplete: body?.requiredComplete, pageCurrent: body?.pageCurrent, safe: body?.safe, reply: {reason: reply?.reason, state: reply?.state?.state || reply?.state}});
  return reply;
}

before(async () => {
  const judge = async body => {
    if (body?.phase !== 'form' || !body.background) return {};
    const answer = {answer: 'ready', needs: '', needsKind: '', botCheck: false, loginWall: false, accountCreation: false, step: 'final', nextControl: '', submitControl: 'Submit Application', confidence: 0.95, blockedKind: ''};
    return {ok: true, ...answer, background: await app.controller.judgment(body, answer)};
  };
  const jobs = Object.keys(BOXES).map(id => ({id, url: urlOf(id), title: 'Analyst', company: 'Lakeside Payments', kit: {answers: []}, cv: PDF, letterPdf: ''}));
  const answer = body => { aiAsked.push(...(body?.fields || []).map(each => String(each.label || ''))); return {answers: [], usd: 0}; };   // the AI knows nothing here; it only says what it was asked
  standIn = await createStandIn({contact: CONTACT, jobs}, {answer, background: handled, pageKind: () => ({role: 'form', kind: 'form', botCheck: false, by: 'ai'}), routes: {'/extension/account-judge': judge, '/extension/review': body => { reviews.push(body); return {}; }}});
  ({context, worker, profile} = await openNightBrowser({chromium, standIn, extensionDir: EXTENSION_DIR, owned: true, storage: {backgroundOwner: OWNER}}));
  await context.route('https://jobs.example.test/**', route => {   // the fictional employer: nothing reaches a network
    if (route.request().method() === 'POST') posts.push(route.request().url());
    return route.fulfill({contentType: 'text/html; charset=utf-8', body: pageWith(BOXES[new URL(route.request().url()).pathname.split('/').pop()])});
  });
  for (const id of Object.keys(BOXES)) worlds[id] = world(id);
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

/** The one open agreement as the page reports it to the app (extension/page/open-asks.js), read in the extension's own world. */
const askedOn = session => worker.evaluate(async id => {
  const {tab} = (await chrome.storage.local.get('backgroundApplySessions')).backgroundApplySessions[id];
  const [{result}] = await chrome.scripting.executeScript({target: {tabId: tab}, func: () => globalThis.__jobadabraOpenAsks(globalThis.__jobadabraPanelForm.fields().map(field => ({...field, filled: false})), label => /certify/i.test(label)).filter(ask => ask.agreement)});
  return result;
}, session);

for (const [mode, label, done] of [['fill', 'Background', 'ready_for_review'], ['auto', 'Full automation', 'waiting_to_submit']]) {
  test(`${label}: only the person's press ticks the agreement, only for the text they read, and the run goes on in the same page`, {timeout: CAP_MS + 30000}, clocked(CAP_MS + 15000, async () => {
    onHang(() => context?.close()); onHang(() => standIn?.close());
    const job = app = worlds[mode];
    const queued = await job.controller.enqueue([{url: job.url, title: 'Analyst', company: 'Lakeside Payments'}], mode);
    assert.equal(queued.ok, true, queued.error);
    at('the poll that hands the job over');
    await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
    const held = await settled(job, onHold, 'the filled form held for its agreement');
    const page = context.pages().find(each => each.url().startsWith(job.url));
    assert.ok(page, `the job was handed over with no page open: ${held.reason}; told: ${JSON.stringify(told.slice(-5))}`);
    const box = page.locator('#certify');
    assert.equal(await box.isChecked(), false, 'the run left the box empty');
    const [ask, ...more] = await askedOn(held.session);
    assert.deepEqual([ask?.text, ask?.links, more.length], [TERMS, [{text: 'applicant terms', url: 'https://jobs.example.test/terms'}], 0]);
    await page.evaluate(() => { globalThis.__written = []; for (const kind of ['input', 'change']) document.addEventListener(kind, event => globalThis.__written.push(event.target.id), true); });
    const tick = (over = {}) => ({label: ask.label, key: ask.key, tick: true, text: ask.text, ...over}), give = async (entry, options) => answerHeld(await job.item(), [entry], job.controller.heldParts, options);

    at('what must not tick');
    for (const [why, entry] of [['a typed answer', {label: ask.label, value: 'Yes'}], ['another text', tick({text: `${TERMS} And more.`})], ['no text', tick({text: ''})], ['an old key', tick({key: 'gone-1'})], ['another question', tick({label: 'First name'})]]) {
      const refused = await give(entry);
      assert.deepEqual([refused.ok, await box.isChecked()], [false, false], `${why}: ${JSON.stringify(refused)}`);
    }
    await page.locator('#terms label').evaluate(node => node.append(' You also agree to a fee.'));
    assert.equal((await give(tick())).ok, false, 'the page now says something else than the person read');
    assert.equal(await box.isChecked(), false);
    await page.locator('#terms label').evaluate(node => node.lastChild.remove());
    assert.deepEqual([(await job.store.read(job.url)).state, await page.evaluate(() => globalThis.__jobadabraStopped === true)], [held.state, true], 'a refused tick leaves the form held');

    at('ticked with something else still open, then unticked');
    assert.equal((await give(tick(), {more: true})).ok, true);
    assert.deepEqual([await box.isChecked(), await page.evaluate(() => globalThis.__jobadabraStopped === true), (await job.store.read(job.url)).state], [true, true, held.state], 'ticked, and the form still waits for the person');
    assert.equal((await give(tick({tick: false}), {more: true})).ok, true);
    assert.equal(await box.isChecked(), false);

    at('the last one: the run goes on');
    const given = await give(tick());
    assert.equal(given.ok, true, JSON.stringify(given));
    const ready = await settled(job, state => state.state === done, 'the form ready once the agreement is ticked');
    assert.equal(ready.session, held.session, 'the same run, on the same page');
    assert.equal(await box.isChecked(), true);
    assert.deepEqual([...new Set(await page.evaluate(() => globalThis.__written))], ['certify'], 'no other field was touched');
    assert.equal(await page.locator('#resume').evaluate(input => input.files.length), 1, 'the CV is still attached');
    assert.deepEqual(posts, [], 'nothing was sent');
  }));
}

/** Runs the job until it waits for the person -> {job, held, box, page, report}: `report` is the form's last report to the app. */
async function heldForm(id) {
  onHang(() => context?.close()); onHang(() => standIn?.close());
  const job = app = worlds[id];
  assert.equal((await job.controller.enqueue([{url: job.url, title: 'Analyst', company: 'Lakeside Payments'}], job.mode)).ok, true);
  await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
  const held = await settled(job, onHold, 'the filled form held for its agreement');
  const page = context.pages().find(each => each.url().split('#')[0] === job.url);
  assert.ok(page, `the job was handed over with no page open: ${held.reason}; told: ${JSON.stringify(told.slice(-5))}`);
  return {job, held, page, box: page.locator('#certify'), report: () => reviews.filter(each => String(each?.url).split('#')[0] === job.url).at(-1)};
}

for (const id of ['named', 'drawn']) {
  test(`a box the site draws itself (${id === 'named' ? 'with a label' : 'with no label'}) is never ticked from the drawer: the job waits for the person on the page`, {timeout: CAP_MS + 30000}, clocked(CAP_MS, async () => {
    const {job, held, box, report} = await heldForm(id);
    // The page may report the drawn box's words (open-asks.js reads them since main moved), but never as a real checkbox: the drawer draws a box only for that (asked-items.js agreementOf).
    assert.equal((report()?.asks || []).some(ask => ask.type === 'checkbox'), false, 'nothing the drawer could draw a box for');
    if (id === 'named') assert.deepEqual(report().asks.map(ask => [ask.label, ask.agreement]), [[TERMS, true]], 'it is named, for the page');
    for (const key of [report()?.asks?.[0]?.key || 'none-1', '']) assert.equal((await answerHeld(await job.item(), [{label: TERMS, key, tick: true, text: TERMS}], job.controller.heldParts)).ok, false);
    assert.deepEqual([await box.getAttribute('aria-checked'), (await job.store.read(job.url)).state, posts], ['false', held.state, []]);
  }));
}

test('a tick the page takes off again is not counted as done: the app reads the box back', {timeout: CAP_MS + 30000}, clocked(CAP_MS, async () => {
  const {job, held, box} = await heldForm('undone'), [ask] = await askedOn(held.session);
  const given = await answerHeld(await job.item(), [{label: ask.label, key: ask.key, tick: true, text: ask.text}], job.controller.heldParts);
  assert.deepEqual([given.ok, await box.isChecked(), (await job.store.read(job.url)).state, posts], [false, false, held.state, []]);
}));

// Owner, 21 Dec 2026, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)": the picks of the drawer are set exactly as the form names them, all or none.
const toolsOn = page => page.locator('[name=tools]').evaluateAll(boxes => boxes.map(box => box.checked));
const toolsAsk = report => (report()?.asks || []).find(ask => /^Tools you use/.test(ask.label));

test('the options picked in the drawer are set exactly on the held page; an answer with one the form does not offer changes nothing; the run then goes on', {timeout: CAP_MS + 30000}, clocked(CAP_MS, async () => {
  const {job, held, page, report} = await heldForm('several'), ask = toolsAsk(report);
  assert.deepEqual([ask?.pickable, ask?.options, await toolsOn(page)], [true, TOOLS, [false, false, false, false]], JSON.stringify(ask));
  const give = async (over, options) => answerHeld(await job.item(), [{label: ask.label, key: ask.key, picks: ['Excel', 'Python (pandas, NumPy)'], ...over}], job.controller.heldParts, options);
  for (const [why, over] of [['one not offered', {picks: ['Excel', 'Fortran']}], ['a part of an option', {picks: ['Python']}], ['options in one text', {picks: ['Excel, SQL']}], ['an old key', {key: 'gone-1'}], ['another question', {label: 'First name'}]]) {
    assert.deepEqual([(await give(over)).ok, await toolsOn(page)], [false, [false, false, false, false]], why);
  }
  assert.equal((await job.store.read(job.url)).state, held.state, 'refused: the form stays with the person');
  assert.equal((await give({picks: ['SQL']}, {more: true})).ok, true);
  assert.equal((await give({})).ok, true);
  assert.deepEqual(await toolsOn(page), [true, true, false, false], 'exactly the last answer: SQL is off again');
  assert.equal((await settled(job, state => state.state === 'ready_for_review', 'the form ready once the question is answered')).session, held.session);
  assert.deepEqual([await toolsOn(page), await page.locator('[name=tools][data-jobadabra-given]').count(), posts], [[true, true, false, false], 4, []], 'every option, picked or not, is now the person\'s; nothing was sent');
}));

test('a page that does not keep every pick gets back the boxes it had, and the form stays with the person', {timeout: CAP_MS + 30000}, clocked(CAP_MS, async () => {
  const {job, held, page, report} = await heldForm('most'), ask = toolsAsk(report);
  const given = await answerHeld(await job.item(), [{label: ask.label, key: ask.key, picks: ['Excel', 'SQL', 'Tableau']}], job.controller.heldParts);
  assert.deepEqual([given.ok, await toolsOn(page), await page.locator('[data-jobadabra-given]').count(), (await job.store.read(job.url)).state], [false, [false, false, false, false], 0, held.state]);
}));

test('an agreement asked as options is pressed only by the person, on the option they picked, and only one of the form\'s own', {timeout: CAP_MS + 30000}, clocked(CAP_MS, async () => {
  const {job, held, page, report} = await heldForm('consent'), ask = (report()?.asks || []).find(each => /privacy notice/.test(each.label));
  const chosen = () => page.locator('[name=privacy]').evaluateAll(radios => radios.map(radio => radio.checked));
  assert.deepEqual([ask?.agreement, ask?.type, ask?.chooseable, ask?.options, await chosen()], [true, 'radio', true, CONSENT_OPTIONS, [false, false]], `nothing is chosen for the person: ${JSON.stringify(ask)}`);
  const give = async (over, options) => answerHeld(await job.item(), [{label: ask.label, key: ask.key, choose: CONSENT_OPTIONS[0], options: CONSENT_OPTIONS, ...over}], job.controller.heldParts, options);
  for (const [why, over] of [['an option the form does not offer', {choose: 'Yes'}], ['a part of an option', {choose: 'Yes, I consent'}], ['an old key', {key: 'gone-1'}], ['another question', {label: 'First name'}], ['no key', {key: ''}], ['options the person did not see', {options: ['Yes', 'No']}], ['no options read', {options: []}]]) {
    assert.deepEqual([(await give(over)).ok, await chosen()], [false, [false, false]], why);
  }
  assert.equal((await job.store.read(job.url)).state, held.state, 'refused: the form stays with the person');
  assert.equal((await give({})).ok, true);
  assert.deepEqual([await chosen(), posts], [[true, false], []], 'their press, on that option, and nothing was sent');
}));

test('a radio pair that is no agreement is never pressed from the drawer, even with its key and options', {timeout: CAP_MS + 30000}, clocked(CAP_MS, async () => {
  const {job, page, report} = await heldForm('colour'), ask = (report()?.asks || []).find(each => /colour/.test(each.label));
  assert.deepEqual([ask?.agreement, ask?.chooseable], [false, undefined], JSON.stringify(ask));
  const given = await answerHeld(await job.item(), [{label: ask.label, key: ask.key, choose: CONSENT_OPTIONS[0], options: CONSENT_OPTIONS}], job.controller.heldParts);
  assert.deepEqual([given.ok, await page.locator('[name=privacy]').evaluateAll(radios => radios.map(radio => radio.checked))], [false, [false, false]]);
}));
