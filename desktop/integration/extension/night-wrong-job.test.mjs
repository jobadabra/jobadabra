// Integration test (extension layer): an Apply that leads to the employer's list of jobs fills no other job's form.
// Why (24 Dec 2026, coordinator's question): the AI called the list "other", yet the first Apply on it was pressed and another job's form was filled and counted for this one. Real: night.mjs runNight,
// the extension as the night copies it, a headless Chromium. Stood in: the site's calls (its AI answers in the model's shape) and made-up pages. No employer, no real site, nothing is sent.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {runNight} from '../../ready-fill/night.mjs';

const NIGHT_MS = 240000;   // hang guard only
const BOARD = 'https://board.example.com', EMPLOYER = 'https://apply.example.net';
const POSTING = `${BOARD}/jobs/companies/acme/engineer-london-464191`, MOVED = `${POSTING}/apply`;
const FORM = `${EMPLOYER}/apply-ui/company/acme/publication/e1308aa1-6397-4e82-9f36-fb6a37e01d87?from=board`;
const formPage = (script = '') => `<!doctype html><title>Your application</title><h1>Your application</h1><form><label>First name <input name="first" required></label>
  <label>Last name <input name="last" required></label><label>Email <input type="email" name="email" required></label><button type="submit">Send application</button></form><script>${script}</script>`;
const posting = apply => `<!doctype html><title>Engineer</title><h1>Engineer</h1><p>We build things. Join us.</p>${apply}`;
const link = (to, more = '') => posting(`<a href="${to}" ${more}>Apply now</a>`);
// Each way an Apply leaves the posting: the page at each address, or {to} for a redirect.
const OTHER_FORM = `${EMPLOYER}/apply-ui/company/acme/publication/77777777-6397-4e82-9f36-fb6a37e01d87`;
const LIST = `${EMPLOYER}/jobs`;
const SHAPES = {
  'job list': {[POSTING]: link(LIST), [LIST]: `<!doctype html><title>Open roles</title><h1>Open roles</h1><ul><li>Nurse <a href="${OTHER_FORM}">Apply now</a></li><li>Cook <a href="${OTHER_FORM}2">Apply now</a></li></ul>`, [OTHER_FORM]: formPage().replace('<h1>Your application</h1>', '<h1>Your application: Nurse</h1>')},
};
const job = {id: 'j1', url: POSTING, title: 'Engineer', company: 'Acme', kit: {answers: []}, cv: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'), letterPdf: ''};
const browserFor = pages => ({launchPersistentContext: async (...args) => {
  const context = await chromium.launchPersistentContext(...args), route = context.route.bind(context);
  onHang(() => context.close());
  const serve = asked => {
    const page = pages[asked.request().url().split('#')[0]];
    return page?.to ? asked.fulfill({status: 302, headers: {location: page.to}}) : asked.fulfill({contentType: 'text/html', body: page || '<!doctype html><title>Missing</title>'});
  };
  context.route = async (...given) => { await route(...given); await route(url => [BOARD, EMPLOYER].includes(url.origin), serve); };
  return context;
}});
const answer = over => ({kind: 'posting', confidence: 0.95, apply_button: '', apply_button_kind: '', apply_route: '', apply_by: 'form', apply_email: '', form_frame: -1, account_step: '',
  register_control: '', signin_control: '', account_button: '', bot_check: false, still_drawing: false, ...over});
const reading = text => (text.includes('Open roles') ? answer({kind: 'other', apply_by: ''}) : text.includes('Send application') ? answer({kind: 'form'}) : answer({apply_button: 'Apply now', apply_button_kind: 'apply'}));

let forms;
before(async () => { forms = await startForms(); });
after(async () => { await forms?.close(); });

for (const [shape, pages] of Object.entries(SHAPES)) test(`no other job's form is filled: ${shape}`, {timeout: NIGHT_MS + 2 * CLOSE_MS}, clocked(NIGHT_MS, async () => {
  const results = [];
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname.split('/').pop();
    if (route === 'result') results.push(JSON.parse(options.body));
    const value = route === 'batch' ? {ok: true, contact: CONTACT, jobs: [job], facts: {}}
      : route === 'ai' ? {model: 'm', stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}, content: [{type: 'text', text: JSON.stringify(reading(String(options.body)))}]} : {ok: true};
    return {ok: true, status: 200, json: async () => value};
  };
  const night = await runNight({chromium: browserFor(pages), site: 'https://site.example', token: 't', fetchImpl, settleMs: 0, record: async () => null,
    extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
  try {
    assert.deepEqual(results.map(({state, wall, filled}) => [state, wall, filled]), [['no-form', '', 0]]);
    assert.equal(night.guard.blocked.length, 0);
  } finally { await night.close(); }
}));
