// Integration test (extension layer): a form our server fills that sits in a frame on an employer's own page is found and filled, because the night asks the AI what the page is, as the person's computer does.
// Why (23 Dec 2026, A219): the fill night answered that ask with nothing, so an embedded form ended "no form" with 0 fields. Real: night.mjs runNight, the extension as the night copies it, a headless Chromium.
// Stood in: the site's calls (its AI answers in the model's shape) and the two pages of the recorded shape e2e/recorded/embedded-form-frame-1. No employer, no real site, no owner data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {runNight} from '../../ready-fill/night.mjs';

const NIGHT_MS = 240000;   // hang guard only: the form fills in seconds
const SHAPE = new URL('../../e2e/recorded/embedded-form-frame-1/', import.meta.url), spec = JSON.parse(fs.readFileSync(new URL('case.json', SHAPE)));
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64');
const job = {id: 'j1', url: spec.pages[0].url, title: 'Engineer', company: 'Example', kit: {answers: []}, cv: PDF, letterPdf: ''};
const isPage = url => spec.pages.some(page => url.href.startsWith(page.url));
const serve = route => route.fulfill({contentType: 'text/html', body: fs.readFileSync(new URL(spec.pages.find(page => route.request().url().startsWith(page.url)).file, SHAPE), 'utf8')});
// The night opens its own browser and routes every request; the recorded pages are routed after it, so they answer first.
const browser = {launchPersistentContext: async (...args) => {
  const context = await chromium.launchPersistentContext(...args), route = context.route.bind(context);
  onHang(() => context.close());
  context.route = async (...given) => { await route(...given); await route(isPage, serve); };
  return context;
}};
// The model's answer to "what is this page": a posting with the form in its first frame, or a form.
const pageAnswer = posting => ({kind: posting ? 'posting' : 'form', confidence: 0.95, apply_button: '', apply_button_kind: '', apply_route: '', apply_by: posting ? 'form' : '', apply_email: '',
  form_frame: posting ? 0 : -1, account_step: '', register_control: '', signin_control: '', account_button: '', bot_check: false, still_drawing: false});

let forms;
before(async () => { forms = await startForms(); });
after(async () => { await forms?.close(); });

test('a form in a frame on an employer page is filled on our server', {timeout: NIGHT_MS + 2 * CLOSE_MS}, clocked(NIGHT_MS, async () => {
  const results = [];
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname.split('/').pop();
    if (route === 'result') results.push(JSON.parse(options.body));
    const value = route === 'batch' ? {ok: true, contact: CONTACT, jobs: [job], facts: {}}
      : route === 'ai' ? {model: 'm', stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}, content: [{type: 'text', text: JSON.stringify(pageAnswer(String(options.body).includes('Frame candidates (')))}]} : {ok: true};
    return {ok: true, status: 200, json: async () => value};
  };
  const night = await runNight({chromium: browser, site: 'https://site.example', token: 't', fetchImpl, settleMs: 0, record: async () => null,
    extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
  try {
    assert.deepEqual(results.map(({state, filled, left}) => [state, filled > 0, left]), [['prepared', true, 0]]);
    assert.equal(night.guard.blocked.length, 0);
  } finally { await night.close(); }
}));
