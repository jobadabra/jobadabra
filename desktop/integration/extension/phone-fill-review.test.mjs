// Integration test (extension layer): the fill for applying from the phone (ready-fill/review.mjs) fills a real form in a real browser and says where every answer came from, without sending it.
// Real: the filler, the extension as the night copies it, a headless Chromium. Stood in: the AI (recorded replies in the model's shape) and a made-up form. No employer, no real site.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {fillForReview} from '../../ready-fill/review.mjs';

const RUN_MS = 240000;   // hang guard only
const URL_ = 'https://careers.example.com/apply/engineer';
const PAGE = `<!doctype html><title>Apply: Engineer</title><h1>Apply</h1><form action="/send" method="post">
<label>First name <input name="first_name" required></label><label>Email <input type="email" name="email" required></label>
<label>How did you hear about us? <input name="heard" value="Your website"></label>
<label>What notice period do you have? <input name="notice" required></label>
<label>Which team would you like to join? <input name="team" required></label>
<label>Why do you want this role? <textarea name="why" required></textarea></label>
<label>Resume/CV <input type="file" name="resume" required></label>
<label>What is your favourite compiler? <input name="compiler" required></label>
<label>What is your disability status? <input name="disability"></label>
<label>Choose a password <input type="password" name="secret" required></label>
<button type="submit">Submit application</button></form>`;
const job = {id: 'j1', url: URL_, title: 'Engineer', company: 'Example', cv: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'), letterPdf: '',
  kit: {answers: [{field: 'team', question: 'Which team would you like to join?', answer: 'The platform team'}]}};
const APPLIED = `<!doctype html><title>Engineer</title><h1>Engineer</h1><p>You have already applied to this position on 3 December. We have received your application.</p>`;
const POSTING = `<!doctype html><title>Engineer</title><h1>Engineer</h1><p>We are looking for an engineer to join the platform team.</p>`;
let shows = PAGE;
const isPage = url => url.href.startsWith(URL_);
const posted = [];
const browser = {launchPersistentContext: async (...args) => {
  const context = await chromium.launchPersistentContext(...args), route = context.route.bind(context);
  onHang(() => context.close());
  context.on('request', request => { if (request.method() === 'POST' && request.url().includes('careers.example.com')) posted.push(request.url()); });
  context.route = async (...given) => { await route(...given); await route(isPage, one => one.fulfill({contentType: 'text/html', body: shows})); };
  return context;
}};
const pageAnswer = {kind: 'form', confidence: 0.95, apply_button: '', apply_button_kind: '', apply_route: '', apply_by: '', apply_email: '', form_frame: -1, account_step: '', register_control: '', signin_control: '', account_button: '', bot_check: false, still_drawing: false};

let forms;
before(async () => { forms = await startForms(); });
after(async () => { await forms?.close(); });

const answered = body => {
  const text = JSON.parse(body).messages.flatMap(m => [].concat(m.content).map(c => typeof c === 'string' ? c : c.text || '')).join('\n');
  const fields = JSON.parse(text.slice(text.lastIndexOf('<form_fields>') + 13, text.lastIndexOf('</form_fields>')));
  const of = words => fields.find(field => field.label.startsWith(words))?.field;
  const answer = (words, value, category, fact) => (of(words) ? [{field: of(words), value, category, use: 'fill', confidence: 'high', fact, declares: 'none'}] : []);
  return {eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], permit_asks: [], private_fields: [],
    answers: [...answer('What notice', 'Happy to discuss it', 'normal', 'notice_period'), ...answer('Which team', 'The platform team', 'normal', 'drafted_kit'), ...answer('Why do you want', 'I like building reliable tools for people.', 'written', 'employment_history'),]};
};

// One fill of the made-up form, with the AI's recorded replies.
const review = (more = {}, asked = []) => {
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname.split('/').pop(), body = String(options.body || '');
    asked.push(body);
    const said = route === 'ai' && body.includes('<form_fields>') ? answered(body) : pageAnswer;
    const value = route === 'ai' ? {model: 'm', stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}, content: [{type: 'text', text: JSON.stringify(said)}]} : {ok: true};
    return {ok: true, status: 200, json: async () => value};
  };
  return fillForReview({chromium: browser, batch: {contact: CONTACT, jobs: [{...job, ...more}], facts: {profile: 'Name: Alex Example'}}, site: 'https://site.example', token: 't', fetchImpl, settleMs: 0,
    extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
};

test('every field is told with where its answer came from, private ones keep no value, and nothing is sent', {timeout: RUN_MS + 2 * CLOSE_MS}, clocked(RUN_MS, async () => {
  const out = await review();
  const by = words => out.fields.find(field => field.label.startsWith(words));
  const seen = words => [by(words)?.state, by(words)?.value];
  assert.equal(out.state, 'filled', JSON.stringify(out.fields));
  assert.deepEqual(seen('First name'), ['saved', CONTACT.first_name], JSON.stringify(out.fields));
  assert.deepEqual(seen('Email'), ['saved', CONTACT.email]);
  assert.deepEqual(seen('How did you hear'), ['page', 'Your website']);
  assert.deepEqual(seen('What notice'), ['guess', 'Happy to discuss it'], JSON.stringify(out.fields));
  assert.deepEqual(seen('Why do you want'), ['proposed', 'I like building reliable tools for people.'], 'a written draft waits to be accepted');
  assert.equal(by('Resume').state, 'document');
  assert.deepEqual(seen('Which team'), ['check', 'The platform team'], JSON.stringify(out.fields));
  assert.deepEqual(seen('What is your favourite'), ['missing', '']);
  assert.deepEqual(seen('What is your disability'), ['empty', '']);
  assert.deepEqual(seen('Choose a password'), ['yours', '']);
  assert.ok(out.picture.length > 1000, 'a picture of the filled form');
  assert.deepEqual([posted.length, out.pressed], [0, 0], 'nothing was sent');
}));

test('a private answer from the phone reaches its field, appears nowhere in the result or the AI asks, and no picture is kept', {timeout: RUN_MS + 2 * CLOSE_MS}, clocked(RUN_MS, async () => {
  shows = PAGE;
  const asked = [], out = await review({private: [{label: 'What is your disability status?', value: 'Made-up private words'}, {label: 'Do you have a criminal record?', value: 'Made-up other words'}]}, asked);
  const by = words => out.fields.find(field => field.label.startsWith(words));
  assert.deepEqual([by('What is your disability')?.state, by('What is your disability')?.filled, by('Do you have a criminal')?.filled], ['yours', true, false], JSON.stringify(out.fields));
  assert.ok(!JSON.stringify(out).includes('Made-up') && !asked.join('').includes('Made-up'), 'the words are in no result and no ask of the AI');
  assert.equal(out.picture, '');
  assert.equal(posted.length, 0);
}));

test('a form showing a field the list hides is told without its picture', {timeout: RUN_MS + 2 * CLOSE_MS}, clocked(RUN_MS, async () => {
  // A made-up secret number already in its box: the list blanks it, so no picture may carry it.
  shows = PAGE.replace('<button type="submit">', '<label>Bank account number <input name="account" value="CH00 0000 0000"></label><button type="submit">');
  const out = await review();
  const hidden = out.fields.find(field => field.label.startsWith('Bank account'));
  assert.deepEqual([out.state, hidden?.state, hidden?.value, out.picture], ['filled', 'yours', '', ''], JSON.stringify(out.fields));
  assert.equal(posted.length, 0);
}));

test('a page with no form that says the application is in is told as already applied; a plain posting stays as the fill found it', {timeout: RUN_MS + 2 * CLOSE_MS}, clocked(RUN_MS, async () => {
  for (const [html, confirmation, expected] of [[APPLIED, true, 'already-applied'], [POSTING, false, 'failed']]) {
    shows = html;
    const judged = [];
    const fetchImpl = async (url, options = {}) => {
      const body = String(options.body || '');
      const asksWhetherReceived = body.includes('code_asked');
      if (asksWhetherReceived) judged.push(body.includes('already applied'));
      const said = asksWhetherReceived ? {confirmation, bot_check: false, code_asked: false, after: 'other', missing: [], spam: false, check_failed: false} : {...pageAnswer, kind: 'other'};
      const value = new URL(url).pathname.endsWith('/ai') ? {model: 'm', stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}, content: [{type: 'text', text: JSON.stringify(said)}]} : {ok: true};
      return {ok: true, status: 200, json: async () => value};
    };
    const out = await fillForReview({chromium: browser, batch: {contact: CONTACT, jobs: [job], facts: {profile: 'Name: Alex Example'}}, site: 'https://site.example', token: 't', fetchImpl, settleMs: 0, fillSeconds: 10,
      extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});
    assert.equal(out.state, expected, JSON.stringify([judged, out.state]));
    assert.deepEqual([judged.length, out.fields.length, !!out.picture], [1, 0, expected === 'already-applied']);
  }
  assert.equal(posted.length, 0);
}));
