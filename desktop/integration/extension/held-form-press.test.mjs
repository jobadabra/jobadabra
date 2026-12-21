// Integration test (extension layer): a form our server fills and holds open (Always on; private spec 2026-12-21-always-on-held-forms.md, 2a) sends once, and only after the person's own press in its live view.
// Real: the night's fill (night.mjs runNight, `hold`), the extension as the night copies it, a real headless Chromium, the live view (live.mjs attach), the person's press (held-press.mjs) and the net (no-submit.mjs).
// Stood in: the site's calls and the viewer (a socket object that sends the messages the app's screen sends). Every host maps to the local fixture server; no employer, no real site, no owner data.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {FORMS, hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {pollUntil} from '../../e2e/lib/wait-on-state.mjs';
import {attach} from '../../ready-fill/live.mjs';
import {runNight} from '../../ready-fill/night.mjs';

const NIGHT_MS = 240000;   // hang guard only: one form fills in under a minute on the Mac
const FORM = FORMS.submitter, URL_ = `https://${FORM.host}${FORM.path}`;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n').toString('base64');
const JOB = {id: 'j1', url: URL_, title: FORM.title, company: FORM.company, kit: {answers: FORM.kit}, cv: PDF, letterPdf: ''};

const until = check => pollUntil(async () => check(), Boolean, {capMs: 60000, tickMs: 50});   // a hang guard: the state comes within a second

let forms;
before(async () => { forms = await startForms(); });
after(async () => { await forms?.close(); });

// One held run of the one job; `reserve` is the site's answer to the person's press.
async function heldRun(hold, reserve = {ok: true, attempt: 'a-1'}) {
  const reserved = [];
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname.split('/').pop();
    if (route === 'reserve') reserved.push(JSON.parse(options.body).job);
    const value = route === 'batch' ? {ok: true, contact: CONTACT, jobs: [JOB], facts: {}} : route === 'reserve' ? reserve : {ok: true};
    return {ok: true, status: 200, json: async () => value};
  };
  const night = await runNight({chromium, site: 'https://site.example', token: 't', fetchImpl, hold, settleMs: 0, record: async () => null,
    extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
  return {night, reserved, page: night.held.get('j1')};
}
// The person's click on the form's button through the live view: the button's place, then the two messages the app's screen sends.
async function clickSend(page, options) {
  const ws = Object.assign(new EventEmitter(), {readyState: 1, OPEN: 1, send: () => {}, close: () => {}});
  await attach(ws, page, options);
  const button = page.getByRole('button', {name: 'Submit Application'});
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox(), at = {t: 'mouse', x: box.x + box.width / 2, y: box.y + box.height / 2, button: 'left', clickCount: 1};
  for (const type of ['mousePressed', 'mouseReleased']) ws.emit('message', JSON.stringify({...at, type}));
}

test('a held form sends exactly once, after the person\'s press and the one reserved attempt; the page alone sends nothing', {timeout: NIGHT_MS}, async () => {
  const {night, page, reserved} = await heldRun(true), before = forms.posts.length;
  try {
    assert.ok(page, 'the filled form is held');
    await page.locator('form').evaluate(form => form.requestSubmit());   // the page by itself: no press in the live view
    await until(() => night.guard.blocked.length === 1);
    assert.deepEqual([reserved, forms.posts.length - before], [[], 0]);
    await clickSend(page, night.press.view(page));
    await until(() => forms.posts.length > before);
    await page.locator('#done').waitFor();
    assert.deepEqual([reserved, forms.posts.length - before, night.press.stateOf('j1')], [['j1'], 1, {state: 'held', attempt: 'a-1'}]);
  } finally { await night.close(); }
});

test('an attempt already taken for this job sends nothing', {timeout: NIGHT_MS}, async () => {
  const {night, page, reserved} = await heldRun(true, {ok: false, error: 'already'}), before = forms.posts.length;
  try {
    await clickSend(page, night.press.view(page));
    await until(() => night.guard.blocked.length === 1);
    assert.deepEqual([reserved, forms.posts.length - before, night.press.stateOf('j1').state], [['j1'], 0, 'refused']);
    assert.ok(await page.locator('input[name=email], #email').first().inputValue(), 'the form is still there with its answers');
  } finally { await night.close(); }
});

test('a run that is not held keeps the full net, also under a press', {timeout: NIGHT_MS}, async () => {
  const {night, page, reserved} = await heldRun(false), before = forms.posts.length;
  try {
    assert.equal(night.press, null);
    await clickSend(page);
    await until(() => night.guard.blocked.length === 1);
    assert.deepEqual([reserved, forms.posts.length - before], [[], 0]);
  } finally { await night.close(); }
});
