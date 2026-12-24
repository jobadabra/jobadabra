// Integration test (extension layer): our server says "a check waits for you" only when one does: an invisible check's corner badge is none, a box to tick is one, and with no answer from the AI it stays unknown.
// Why (24 Dec 2026, the first real fills): any check's frame counted, so nearly every Greenhouse and Lever form came back as a check with nothing on it to solve. Real: night.mjs runNight, the extension as the night copies it
// with its own panel reader, a headless Chromium. Stood in: the site's calls (its AI answers in the model's shape), a made-up form and a made-up check frame. No employer, no real site, no real check.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {runNight} from '../../ready-fill/night.mjs';

const NIGHT_MS = 240000;   // hang guard only
const URL_ = 'https://careers.example.com/apply/engineer', FRAME = 'https://careers.example.com/recaptcha/frame';
const form = check => `<!doctype html><title>Apply: Engineer</title><h1>Apply</h1><form>
<label>First name <input name="first_name" required></label><label>Email <input type="email" name="email" required></label>${check === 'box' ? BOX : ''}
<button type="submit">Submit application</button></form>${check === 'badge' ? BADGE : ''}`;
const BADGE = `<div style="position:fixed;right:0;bottom:14px;width:256px;height:60px"><div><iframe src="${FRAME}?size=invisible" width="256" height="60" style="border:0"></iframe></div><textarea name="g-recaptcha-response" style="display:none"></textarea></div>`;
const BOX = `<div style="width:304px;height:78px"><div><iframe src="${FRAME}?size=normal" width="304" height="78" style="border:0"></iframe></div><textarea name="g-recaptcha-response" style="display:none"></textarea></div>`;
const job = {id: 'j1', url: URL_, title: 'Engineer', company: 'Example', kit: {answers: []}, cv: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'), letterPdf: ''};
const pageAnswer = {kind: 'form', confidence: 0.95, apply_button: '', apply_button_kind: '', apply_route: '', apply_by: '', apply_email: '', form_frame: -1, account_step: '', register_control: '', signin_control: '', account_button: '', bot_check: false, still_loading: false};
const judged = {answer: 'ready', blocked_kind: '', needs: '', needs_kind: '', step: 'final', next_control: '', submit_control: 'Submit application', bot_check: false, login_wall: false, account_to_create: false, confidence: 0.99};

let forms;
before(async () => { forms = await startForms(); });
after(async () => { await forms?.close(); });

const nightFor = (title, {check, ai = judged, says, asks}) => test(title, {timeout: NIGHT_MS + 2 * CLOSE_MS}, clocked(NIGHT_MS, async () => {
  const results = [], asked = [], browser = {launchPersistentContext: async (...args) => {
    const context = await chromium.launchPersistentContext(...args), route = context.route.bind(context);
    onHang(() => context.close());
    context.route = async (...given) => { await route(...given); await route(url => url.href.startsWith('https://careers.example.com/'), one => one.fulfill({contentType: 'text/html', body: one.request().url().startsWith(FRAME) ? '<!doctype html><p>protected</p>' : form(check)})); };
    return context;
  }};
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname.split('/').pop(), body = String(options.body || '');
    if (route === 'result') results.push(JSON.parse(body));
    const judging = route === 'ai' && body.includes('Buttons and links');
    if (judging) asked.push(body);
    if (judging && !ai) return {ok: false, status: 503, json: async () => ({})};
    const value = route === 'batch' ? {ok: true, contact: CONTACT, jobs: [job], facts: {}}
      : route === 'ai' ? {model: 'm', stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}, content: [{type: 'text', text: JSON.stringify(judging ? ai : pageAnswer)}]} : {ok: true};
    return {ok: true, status: 200, json: async () => value};
  };
  const night = await runNight({chromium: browser, site: 'https://site.example', token: 't', fetchImpl, settleMs: 0, record: async () => null,
    extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
  try {
    assert.ok(results[0].filled >= 2, `filled ${results[0].filled}, state ${results[0].state}`);
    assert.deepEqual([results[0].humanCheck, asked.length], [says, asks]);
    if (check === 'badge') assert.match(asked[0], /Corner badge/, 'the judge is told of the badge');
    assert.equal(night.guard.blocked.length, 0);
  } finally { await night.close(); }
}));

nightFor('only an invisible check\'s corner badge: no check waits', {check: 'badge', says: false, asks: 1});
nightFor('a box to tick is a check, whatever the AI would say, and it is not asked', {check: 'box', says: true, asks: 0});
nightFor('the AI sees a check the reader did not: it is one', {check: 'badge', ai: {...judged, answer: 'needs_person', bot_check: true}, says: true, asks: 1});
nightFor('no answer from the AI: unknown, neither a check nor none', {check: 'badge', ai: null, says: null, asks: 1});
nightFor('a page with no check frame is never judged for one', {check: '', says: false, asks: 0});
