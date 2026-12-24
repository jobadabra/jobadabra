// Integration test (extension layer): a form our server fills and holds open (Always on; private spec 2026-12-21-always-on-held-forms.md, 2a) sends once, and only after the person's own press in its live view.
// Real: the night's fill (night.mjs runNight, `hold`), the extension as the night copies it, a real headless Chromium, the live view (live.mjs attach), the person's press (held-press.mjs) and the net (no-submit.mjs).
// Stood in: the site's calls and the viewer (a socket object that sends the messages the app's screen sends). Every host maps to the local fixture server; no employer, no real site, no owner data.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {FORMS, hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {at, CLOSE_MS, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {pollUntil} from '../../e2e/lib/wait-on-state.mjs';
import {REST_MS} from '../../ready-fill/held-save.mjs';
import {attach} from '../../ready-fill/live.mjs';
import {runNight} from '../../ready-fill/night.mjs';

const NIGHT_MS = 240000;   // hang guard only: one form fills in under a minute on the Mac
const FORM = FORMS.submitter, URL_ = `https://${FORM.host}${FORM.path}`;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n').toString('base64');
const JOB = {id: 'j1', url: URL_, title: FORM.title, company: FORM.company, kit: {answers: FORM.kit}, cv: PDF, letterPdf: ''};

const until = (what, check) => { at(what); return pollUntil(async () => check(), Boolean, {capMs: capOf(60000), tickMs: 50}); };   // a hang guard: the state comes within a second
const held = (name, body) => test(name, {timeout: NIGHT_MS + 2 * CLOSE_MS}, clocked(NIGHT_MS, body));
// The night opens its own browser: a hang closes it from the moment it is there, also while the form is still being filled.
const closing = {launchPersistentContext: async (...args) => { const context = await chromium.launchPersistentContext(...args); onHang(() => context.close()); return context; }};

let forms;
before(async () => { forms = await startForms(); });
after(async () => { await forms?.close(); });

// The server's two AI judgments at a Send (held-send.mjs), as a model would answer: the form's one sending button, then the thank-you page.
const asked = [], SENT = {confirmation: true, after: 'other', bot_check: false};
let shows = SENT;   // what the page after the send is, in the judge's words
const ai = params => {
  const sent = JSON.stringify(params.messages), judging = sent.includes('Buttons and links');
  if (judging) asked.push('form'); else if (sent.includes('Visible fields:')) asked.push('after');   // the extension left in the page asks questions of its own: not counted
  const found = judging ? {answer: 'ready', blocked_kind: '', needs: '', needs_kind: '', step: 'final', next_control: '', submit_control: 'Submit Application', bot_check: false, login_wall: false, account_to_create: false, confidence: 0.99}
    : shows;
  return {content: [{type: 'text', text: JSON.stringify(found)}], stop_reason: 'end_turn'};
};

// One held run of the one job; `reserve` is the site's answer to the person's press.
async function heldRun(hold, reserve = {ok: true}) {
  const reserved = [], reports = [], pages = [];   // pages: the form as the site has it, newest last
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname.split('/').pop();
    if (route === 'reserve') { const given = JSON.parse(options.body); reserved.push(given.job); if (reserve.ok) reserve = {ok: true, attempt: given.attempt}; }
    if (route === 'handoff') pages.push(JSON.parse(options.body));
    if (route === 'press') reports.push(JSON.parse(options.body));
    if (route === 'ai') return {ok: true, status: 200, json: async () => ai(JSON.parse(options.body))};
    const value = route === 'batch' ? {ok: true, contact: CONTACT, jobs: [JOB], facts: {}} : route === 'reserve' ? reserve : {ok: true};
    return {ok: true, status: 200, json: async () => value};
  };
  at('the night filling the form');
  const night = await runNight({chromium: closing, site: 'https://site.example', token: 't', fetchImpl, hold, settleMs: 0, record: async () => null,
    extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
  return {night, reserved, reports, pages, page: night.held.get('j1')};
}
// The person's screen: what it hears about the send, and a click through the live view (the control's place, then the two messages the app sends).
async function viewer(page, options) {
  const said = [], ws = Object.assign(new EventEmitter(), {readyState: 1, OPEN: 1, close: () => {}, send: raw => { const message = JSON.parse(raw); if (message.kind === 'press') said.push(`${message.state} ${message.reason}${message.confirmed ? ' confirmed' : ''}`.trim()); }});
  await attach(ws, page, options);
  return {said, send: () => ws.emit('message', JSON.stringify({t: 'send'})), click: async target => clickOn(ws, target), key: key => { for (const up of [false, true]) ws.emit('message', JSON.stringify({t: 'key', key, up, text: key === 'Enter' ? '\r' : '', code: 13})); }};
}
const sendButton = page => page.getByRole('button', {name: 'Submit Application'});
async function clickOn(ws, button) {
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox(), at = {t: 'mouse', x: box.x + box.width / 2, y: box.y + box.height / 2, button: 'left', clickCount: 1};
  for (const type of ['mousePressed', 'mouseReleased']) ws.emit('message', JSON.stringify({...at, type}));
}

held('a held form sends exactly once, after the person\'s press on its button; the page alone, a click into an answer and Enter there send nothing', async () => {
  const {night, page, reserved, reports} = await heldRun(true), before = forms.posts.length;
  try {
    assert.ok(page, 'the filled form is held');
    const me = await viewer(page, night.press.view(page)), blocked = n => until(`send ${n} being held back`, () => night.guard.blocked.length === n), send = () => page.locator('form').evaluate(form => form.requestSubmit());
    await send(); await blocked(1);   // the page by itself
    await me.click(page.locator('#email')); await until('the answer having the keys', () => page.evaluate('document.activeElement.id').then(id => id === 'email'));
    await send(); await blocked(2);
    me.key('Enter'); await blocked(3);
    assert.deepEqual([reserved, forms.posts.length - before], [[], 0]);
    await me.click(sendButton(page));
    at('the employer\'s page saying it was sent'); await page.locator('#done').waitFor({timeout: capOf(60000)});
    await until('the viewer hearing it arrived', () => me.said.includes('sent answered confirmed'));
    await me.click(sendButton(page)); await blocked(4);   // the page still shows its form: a second press sends nothing
    const told = () => reports.map(each => `${each.job} ${each.state} ${each.reason}`.trim());
    await until('the site hearing it arrived', () => reports.at(-1)?.confirmed === true);
    assert.deepEqual([reserved, forms.posts.length - before, me.said.slice(-3)], [['j1'], 1, ['asking', 'sent', 'sent answered confirmed']]);
    assert.deepEqual(told().slice(-3), ['j1 asking', 'j1 sent', 'j1 sent answered']);
  } finally { await night.close(); }
});

held('the app\'s Send clicks the form\'s own button once, the employer gets one application, and the site hears it arrived; a second Send does nothing', async () => {
  const {night, page, reserved, reports} = await heldRun(true), before = forms.posts.length;
  try {
    const me = await viewer(page, night.press.view(page));
    asked.length = 0;
    me.send(); me.send();
    await until('the site hearing it arrived', () => reports.at(-1)?.confirmed === true);
    me.send();
    assert.deepEqual([reserved, forms.posts.length - before, asked], [['j1'], 1, ['form', 'after']]);
    assert.deepEqual(me.said.slice(1), ['asking', 'sent', 'sent answered confirmed']);
  } finally { await night.close(); }
});

held('what the person changes in the live view is at the site a moment later, with the night\'s own words beside it; the page after their Send is not', async () => {
  const {night, page, pages} = await heldRun(true), email = kept => kept.snapshot.fields.find(field => field.id === 'email')?.value;
  try {
    assert.deepEqual([pages.length, email(pages[0])], [1, CONTACT.email], 'as our fill left it');
    const me = await viewer(page, night.press.view(page));
    await me.click(page.locator('#email')); await until('the answer having the keys', () => page.evaluate('document.activeElement.id').then(id => id === 'email'));
    me.key('End'); me.key('z');
    await until('the change being at the site', () => email(pages.at(-1)) === `${CONTACT.email}z`);
    assert.deepEqual(pages.at(-1).night, pages[0].night);
    const before = pages.length;
    me.send(); await until('the viewer hearing it arrived', () => me.said.includes('sent answered confirmed'));
    await me.click(page.locator('body')); await new Promise(done => { setTimeout(done, REST_MS + 1000); });   // nothing to wait on: what must not happen is a save
    assert.equal(pages.length, before);
  } finally { await night.close(); }
});

held('a page that went on without saying so is sent, not confirmed; a second Send does nothing', async () => {
  shows = {confirmation: false, after: 'moved', bot_check: false};
  const {night, page, reserved, reports} = await heldRun(true), before = forms.posts.length;
  try {
    const me = await viewer(page, night.press.view(page));
    me.send();
    await until('the site hearing the page went on', () => reports.at(-1)?.reason === 'moved_on');
    me.send();
    assert.deepEqual([reserved, forms.posts.length - before, me.said.slice(1)], [['j1'], 1, ['asking', 'sent', 'sent moved_on']]);
  } finally { shows = SENT; await night.close(); }
});

held('an attempt already taken for this job sends nothing, says so, and leaves the form with its answers', async () => {
  const {night, page, reserved} = await heldRun(true, {ok: false, error: 'already'}), before = forms.posts.length;
  try {
    const me = await viewer(page, night.press.view(page));
    await me.click(sendButton(page));
    await until('the send being held back', () => night.guard.blocked.length === 1);
    assert.deepEqual([reserved, forms.posts.length - before, me.said.at(-1)], [['j1'], 0, 'refused attempt_already_reserved']);
    assert.ok(await page.locator('#email').inputValue(), 'the form is still there with its answers');
  } finally { await night.close(); }
});

held('a run that is not held keeps the full net, also under a press', async () => {
  const {night, page, reserved} = await heldRun(false), before = forms.posts.length;
  try {
    assert.equal(night.press, null);
    await (await viewer(page)).click(sendButton(page));
    await until('the send being held back', () => night.guard.blocked.length === 1);
    assert.deepEqual([reserved, forms.posts.length - before], [[], 0]);
  } finally { await night.close(); }
});
