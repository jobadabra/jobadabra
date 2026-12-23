// Integration test (extension layer): a menu on a form our server fills is picked by meaning, because the night answers "which of these choices?" as the person's computer does.
// Why (23 Dec 2026, a real form on every server run): the night answered that ask with nothing, so required consent and location menus ended "clicked, but no option matched". Real: night.mjs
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
<p id="q">Do you consent to us retaining your data for future openings? *</p>
<button type="button" id="keep" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="q" aria-required="true">Choose</button>
<button type="submit">Submit application</button></form>
<script>
const button = document.getElementById('keep');
const open = () => {
  if (document.getElementById('popup')) return;
  const list = document.body.appendChild(document.createElement('div'));
  list.id = 'popup'; list.setAttribute('role', 'listbox');
  for (const text of ['Yes, I consent.', 'No, I do not consent.']) {
    const option = list.appendChild(document.createElement('div'));
    option.setAttribute('role', 'option'); option.textContent = text;
    option.addEventListener('click', () => { button.textContent = text; button.setAttribute('aria-expanded', 'false'); list.remove(); });
  }
  button.setAttribute('aria-controls', 'popup'); button.setAttribute('aria-expanded', 'true');
};
button.addEventListener('mousedown', open);
</script>`;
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

// The answering model's reply for the whole form, in its schema: the menu is a consent about this application (the form's own field id is read from the ask).
const answered = body => {
  const text = JSON.parse(body).messages.flatMap(m => [].concat(m.content).map(c => typeof c === 'string' ? c : c.text || '')).join('\n');
  const fields = JSON.parse(text.slice(text.lastIndexOf('<form_fields>') + 13, text.lastIndexOf('</form_fields>')));
  const menu = fields.find(field => field.label.startsWith('Do you consent'));
  return {eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], permit_asks: [], private_fields: [],
    answers: menu ? [{field: menu.field, value: '', category: 'consent', use: 'fill', confidence: 'high'}] : []};
};

const nightFor = (title, acceptConsents, expected, asks) => test(title, {timeout: NIGHT_MS + 2 * CLOSE_MS}, clocked(NIGHT_MS, async () => {
  const results = [], picked = [];
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname.split('/').pop(), body = String(options.body || '');
    if (route === 'result') results.push(JSON.parse(body));
    let said = pageAnswer;
    if (route === 'ai' && body.includes('<form_fields>')) said = answered(body);
    if (route === 'ai' && body.includes('No, I do not consent.') && body.includes('"choice"')) { picked.push(1); said = {choice: 'Yes, I consent.', agreement: true}; }
    const value = route === 'batch' ? {ok: true, contact: {...CONTACT, acceptConsents}, jobs: [job], facts: {profile: 'Name: Alex Example'}}
      : route === 'ai' ? {model: 'm', stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}, content: [{type: 'text', text: JSON.stringify(said)}]} : {ok: true};
    return {ok: true, status: 200, json: async () => value};
  };
  const night = await runNight({chromium: browser, site: 'https://site.example', token: 't', fetchImpl, settleMs: 0, record: async () => null,
    extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
  try {
    assert.deepEqual(results.map(({state, left}) => [state, left]), [expected]);
    assert.equal(picked.length > 0, asks, 'whether the AI was asked which choice');
    assert.equal(night.guard.blocked.length, 0);
  } finally { await night.close(); }
}));

nightFor('a required consent menu is picked on our server when the switch is on', true, ['prepared', 0], true);
nightFor('with the switch off the consent menu is left to the person', false, ['partial', 1], false);
