// Integration test (extension layer): a box over a form our server fills is closed, because the night answers "which button only closes this?" as the person's computer does.
// Why (23 Dec 2026, met live): a notice with only an x stayed over the form, the night answered that ask with nothing, and the job ended "no form". Real: night.mjs
// runNight, the extension as the night copies it, a headless Chromium. Stood in: the site's calls (its AI answers in the model's shape) and a made-up form. No employer, no real site.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {runNight} from '../../ready-fill/night.mjs';

const NIGHT_MS = 240000;   // hang guard only
const URL_ = 'https://careers.example.com/apply/engineer';
const PAGE = `<!doctype html><title>Apply: Engineer</title><h1>Apply</h1><form>
<label>First name <input name="first_name" required></label><label>Email <input type="email" name="email" required></label>
<button type="submit">Submit application</button></form>
<div id="notice" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:10">
<div style="margin:120px auto;width:420px;background:#fff;padding:24px"><button type="button" aria-label="Close" onclick="document.getElementById('notice').remove()">&times;</button>
<h2>Please watch out for recruitment scams!</h2><p>We never ask for money or messages outside our own addresses.</p></div></div>`;
const job = {id: 'j1', url: URL_, title: 'Engineer', company: 'Example', kit: {answers: []}, cv: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'), letterPdf: ''};
const isPage = url => url.href.startsWith(URL_);
const browser = {launchPersistentContext: async (...args) => {
  const context = await chromium.launchPersistentContext(...args), route = context.route.bind(context);
  onHang(() => context.close());
  context.route = async (...given) => { await route(...given); await route(isPage, one => one.fulfill({contentType: 'text/html', body: PAGE})); };
  return context;
}};
const pageAnswer = {kind: 'form', confidence: 0.95, apply_button: '', apply_button_kind: '', apply_route: '', apply_by: '', apply_email: '', form_frame: -1, account_step: '', register_control: '', signin_control: '', account_button: '', bot_check: false, still_drawing: false};

let forms;
before(async () => { forms = await startForms(); });
after(async () => { await forms?.close(); });

const nightFor = (title, effect, expected) => test(title, {timeout: NIGHT_MS + 2 * CLOSE_MS}, clocked(NIGHT_MS, async () => {
  const results = [], asked = [];
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname.split('/').pop(), body = String(options.body || '');
    if (route === 'result') results.push(JSON.parse(body));
    let said = pageAnswer;
    if (route === 'ai' && body.includes('gets rid of it')) { asked.push(1); said = {button: JSON.parse([JSON.parse(body).messages[0].content].flat().map(c => c.text || c).join('')).buttons[0], effect}; }
    const value = route === 'batch' ? {ok: true, contact: CONTACT, jobs: [job], facts: {}}
      : route === 'ai' ? {model: 'm', stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}, content: [{type: 'text', text: JSON.stringify(said)}]} : {ok: true};
    return {ok: true, status: 200, json: async () => value};
  };
  const night = await runNight({chromium: browser, site: 'https://site.example', token: 't', fetchImpl, settleMs: 0, record: async () => null,
    extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
  try {
    assert.equal(asked.length > 0, true, 'the AI was asked which button only closes the box');
    assert.equal(results[0].filled >= 2, expected, `filled ${results[0].filled}, state ${results[0].state}`);
    assert.equal(night.guard.blocked.length, 0);
  } finally { await night.close(); }
}));

nightFor('a notice over the form is closed on our server and the form is filled', 'closes_only', true);
nightFor('a button that would agree to something is not pressed', 'other', false);
