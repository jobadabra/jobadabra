// Integration test (extension layer): our server does not call a run "no form" while the extension is still working its way past a "how do you want to start?" dialog.
// Why (23 Dec 2026, two employers' own logs): after Apply, a pass on the posting reported "0 filled" and the night ended there, before the manual route led to the sign-in page. Real: night.mjs
// runNight, the extension as the night copies it, a headless Chromium. Stood in: the site's calls (its AI answers in the model's shape) and two made-up pages. No employer, no real site.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {runNight} from '../../ready-fill/night.mjs';

const NIGHT_MS = 240000;   // hang guard only
const HOST = 'https://careers.example.com', POSTING = `${HOST}/job/engineer`, SIGNIN = `${HOST}/account/signin`;
const PAGES = {
  [POSTING]: `<!doctype html><title>Engineer</title><h1>Engineer</h1><p>We build things. Join us.</p>
    <a href="#start" id="apply" role="button">Apply</a>
    <div id="start" role="dialog" aria-modal="true" aria-label="Start your application" hidden><h2>Start your application</h2>
      <label>Language <select><option>English</option><option>Deutsch</option></select></label><a href="/account/signin">Apply manually</a><button type="button">Use my last application</button></div>
    <script>document.getElementById('apply').addEventListener('click', event => { event.preventDefault(); document.getElementById('start').hidden = false; });</script>`,
  [SIGNIN]: `<!doctype html><title>Sign in</title><h1>Sign in</h1><form><label>Email address <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button type="submit">Sign In</button></form><a href="/account/new">Create Account</a>`,
};
const PLAIN = `${HOST}/job/poster`;
PAGES[PLAIN] = '<!doctype html><title>Poster</title><h1>Poster</h1><p>We are glad you read this. Nothing to press here.</p>';
const job = {id: 'j1', url: POSTING, title: 'Engineer', company: 'Example', kit: {answers: []}, cv: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'), letterPdf: ''};
const isPage = url => url.origin === HOST;
const serve = route => route.fulfill({contentType: 'text/html', body: PAGES[route.request().url().split('#')[0]] || '<!doctype html><title>Missing</title>'});
const browser = {launchPersistentContext: async (...args) => {
  const context = await chromium.launchPersistentContext(...args), route = context.route.bind(context);
  onHang(() => context.close());
  context.route = async (...given) => { await route(...given); await route(isPage, serve); };
  return context;
}};
const answer = over => ({kind: 'posting', confidence: 0.95, apply_button: '', apply_button_kind: '', apply_route: '', apply_by: 'form', apply_email: '', form_frame: -1, account_step: '',
  register_control: '', signin_control: '', account_button: '', bot_check: false, still_drawing: false, ...over, ...(over.apply_button ? {apply_button_kind: 'apply'} : {})});
// The model's reading of each page, by what the page shows.
const reading = text => text.includes('Password') ? answer({kind: 'account', apply_by: '', account_step: 'signin', signin_control: 'Sign In', register_control: 'Create Account'})
  : text.includes('Apply manually') ? answer({apply_button: 'Apply manually', apply_route: 'manual'}) : answer({apply_button: 'Apply'});

let forms;
before(async () => { forms = await startForms(); });
after(async () => { await forms?.close(); });

const nightFor = (title, posting, expected) => test(title, {timeout: NIGHT_MS + 2 * CLOSE_MS}, clocked(NIGHT_MS, async () => {
  const results = [], asks = [];
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname.split('/').pop();
    if (route === 'result') results.push(JSON.parse(options.body));
    if (route === 'ai') asks.push(String(options.body).includes('Apply manually'));
    const value = route === 'batch' ? {ok: true, contact: CONTACT, jobs: [{...job, url: posting}], facts: {}}
      : route === 'ai' ? {model: 'm', stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}, content: [{type: 'text', text: JSON.stringify(reading(String(options.body)))}]} : {ok: true};
    return {ok: true, status: 200, json: async () => value};
  };
  const night = await runNight({chromium: browser, site: 'https://site.example', token: 't', fetchImpl, settleMs: 0, record: async () => null,
    extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
  try {
    assert.deepEqual(results.map(({state, wall}) => [state, wall]), [expected]);
    assert.equal(night.guard.blocked.length, 0);
  } finally { await night.close(); }
}));

nightFor('a slow start-route dialog ends at the sign-in page, not "no form"', POSTING, ['wall', 'account']);
nightFor('a posting with nothing to press is still "no form", not "ran out of time"', PLAIN, ['no-form', '']);
