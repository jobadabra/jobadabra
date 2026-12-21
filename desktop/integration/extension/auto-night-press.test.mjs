// Integration test (extension layer): the cloud browser's Full automation night (desktop/ready-fill/auto-night.mjs; spec docs/superpowers/specs/2026-11-08-cloud-browser-runner-design.md, "auto") presses a real
// form's Submit exactly once, and only for an item that carries its own confirmation (owner, 10 Nov 2026: "Build it now (Recommended)").
// Real: the night itself (night.mjs runNight task `auto`), the extension as the night copies it (owned), a real headless Chromium, the gate (submit-gate.js) and the net (no-submit.mjs). Stood in: the site (its
// batch, live line, /reserve, /result, and its AI: the form judge and the confirmation judge answer from the fixture page's own truth, as a model does on it). Every host maps to the local fixture server
// (forms.mjs); no employer, no real site, no owner data: the applicant is the fixture's fictional one.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CONTACT} from '../../e2e/lib/apply-fixtures.mjs';
import {FORMS, hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {EXTENSION_DIR, runNight} from '../../ready-fill/night.mjs';
import {autoAll} from '../../ready-fill/auto-night.mjs';
import {answererFor, siteClient} from '../../ready-fill/night-ai.mjs';

const NIGHT_MS = 240000;   // hang guard only: one form fills, is judged and sent in under a minute on the Mac
const FORM = FORMS.submitter, URL_ = `https://${FORM.host}${FORM.path}`;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n').toString('base64');
const NOW = Date.now();   // clock: relative every item time is minutes or days before this one reading, compared with the night's own clock
const itemOf = (id, change = {}) => ({job: id, url: URL_, session: `night${id}`, state: 'cloud', manualOverride: false, mode: 'auto', chosenAt: new Date(NOW - 86400000).toISOString(),
  autoConfirmedAt: new Date(NOW - 3600000).toISOString(), queuedAt: NOW - 3000000, allowIneligible: false, waitMin: 0, ...change});
const jobOf = (id, change) => ({id, url: URL_, title: FORM.title, company: FORM.company, kit: {answers: FORM.kit}, cv: PDF, letterPdf: '', item: itemOf(id, change), stage: 'Kit ready', eligible: true});
const said = value => ({content: [{type: 'text', text: JSON.stringify(value)}], stop_reason: 'end_turn', usage: {}});
const userText = params => (params.messages || []).map(message => [message.content].flat().map(part => (typeof part === 'string' ? part : part?.text || '')).join('\n')).join('\n');

// The site, faked at fetch: one night of `jobs`; its AI answers the form judge from the sketch (every required field filled: ready, the form's own Submit) and the confirmation from the landed page.
function site(jobs, {facts = {}, essay = null} = {}) {
  const seen = {results: [], reserved: [], asked: []};
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname.split('/').pop(), body = options.body ? JSON.parse(options.body) : null;
    const reply = value => ({ok: true, status: 200, json: async () => value});
    if (route === 'batch') return reply({ok: true, line: true, task: 'auto', sentAt: new Date(NOW - 600000).toISOString(), contact: CONTACT, jobs, facts});
    if (route === 'progress') return reply({ok: true});
    if (route === 'reserve') { seen.reserved.push(body.job); return reply({ok: true, attempt: `attempt-${body.job}`}); }
    if (route === 'result') { seen.results.push(body); return reply({ok: true}); }
    if (route !== 'ai') return reply({});
    const text = userText(body);
    if (/<form_fields>/.test(text)) {
      seen.asked.push('answers');
      const fields = JSON.parse(text.split('<form_fields>')[1].split('</form_fields>')[0]);
      return reply(said({eligible: true, eligibility_note: '', pay_asks: [], answers: fields.map(({field}) => ({field, note: '', use: 'fill', declares: 'none', ...(field === 'why' ? {category: 'written', fact: 'none', ...essay} : field === 'identity' ? {category: 'demographic', fact: 'none', value: '', use: 'kind', confidence: 'low'} : {category: 'normal', fact: 'years_experience', value: '9', confidence: 'high'})}))}));
    }
    if (/JOB APPLICATION form/.test(body.system)) {
      seen.asked.push('form');
      const empty = /· required · empty/.test(text);
      return reply(said({answer: empty ? 'needs_person' : 'ready', blocked_kind: '', needs: '', needs_kind: '', step: 'final', next_control: '', submit_control: empty ? '' : 'Submit Application', bot_check: false, login_wall: false, account_to_create: false, confidence: 0.95}));
    }
    if (/confirmation that an application was submitted/.test(body.system)) { seen.asked.push('confirmation'); return reply(said({confirmation: /successfully submitted/.test(text), bot_check: false})); }
    seen.asked.push('other');
    return reply({error: 'not asked here'});
  };
  return {fetchImpl, seen};
}

let forms;
before(async () => { forms = await startForms(); });
after(async () => { await forms?.close(); });
const night = s => runNight({chromium, site: 'https://site.example', token: 't', task: 'auto', fetchImpl: s.fetchImpl,
  extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}});

test('an item with its own confirmation is filled, judged ready, reserved and pressed exactly once; the receipt makes it submitted', {timeout: NIGHT_MS}, async () => {
  const s = site([jobOf('j1')]), before = forms.posts.length;
  await night(s);
  assert.deepEqual(s.seen.results.map(result => [result.job, result.state, result.why, result.attempt]), [['j1', 'submitted', 'receipt', 'attempt-j1']], `asked: ${s.seen.asked.join(',')}`);
  assert.deepEqual(s.seen.reserved, ['j1']);
  assert.equal(forms.posts.length - before, 1, 'the form received exactly one submission');
});

// Why (14 Dec 2026, owner: "Send it (Recommended)"): the first Apply for me run on our servers filled 3 forms and sent none, because the AI had answered an optional open question on each.
for (const [name, confidence, sends] of [['an optional question the AI answered is sent with the form', 'medium', true], ['an unfinished AI answer stops the send', 'low', false]]) {
  test(name, {timeout: NIGHT_MS}, async () => {
    const id = sends ? 'j3' : 'j4', url = `${URL_}?essay=1`, job = jobOf(id), before = forms.posts.length;
    const s = site([{...job, url, kit: {answers: []}, item: {...job.item, url}}], {facts: {profile: 'Keeps Linux servers running: 9 years of experience with Linux.'}, essay: {value: 'I like keeping servers running.', confidence}});
    await night(s);
    assert.deepEqual(s.seen.results.map(result => result.state), [sends ? 'submitted' : 'not_submitted'], `asked: ${s.seen.asked.join(',')}`);
    assert.equal(forms.posts.length - before, sends ? 1 : 0);
  });
}

test('an item without its own confirmation is never reserved and the form receives nothing', {timeout: NIGHT_MS}, async () => {
  const s = site([jobOf('j2', {autoConfirmedAt: ''})]), before = forms.posts.length;
  await night(s);
  assert.deepEqual(s.seen.reserved, []);
  assert.equal(forms.posts.length - before, 0);
  assert.deepEqual(s.seen.results.map(result => [result.job, result.state, result.why]), [['j2', 'not_submitted', 'not_confirmed']], `asked: ${s.seen.asked.join(',')}`);
});

test('an optional demographic choice stays blank without stopping a ready submission', {timeout: NIGHT_MS}, async () => {
  const id = 'j5', url = `${URL_}?identity=1`, job = jobOf(id), before = forms.posts.length;
  const s = site([{...job, url, kit: {answers: []}, item: {...job.item, url}}], {facts: {profile: 'Keeps Linux servers running: 9 years of experience with Linux.'}});
  await night(s);
  assert.deepEqual(s.seen.results.map(result => [result.state, result.why]), [['submitted', 'receipt']], `asked: ${s.seen.asked.join(',')}`);
  assert.deepEqual(s.seen.reserved, ['j5']);
  assert.equal(forms.posts.length - before, 1, 'the optional demographic is left blank while the ready form submits');
});

test('a late written answer from the timed-out job does not hold the next job', {timeout: NIGHT_MS}, async () => {
  const firstUrl = `${URL_}?essay=1&case=late-first`, secondUrl = `${URL_}?identity=1&case=late-second`;
  const first = {...jobOf('j6'), url: firstUrl, item: itemOf('j6', {url: firstUrl})};
  const second = {...jobOf('j7'), url: secondUrl, kit: {answers: []}, item: itemOf('j7', {url: secondUrl})};
  const s = site([first, second]);
  const firstAnswer = Promise.withResolvers();
  const batch = {sentAt: new Date(NOW - 600000).toISOString(), jobs: [first, second], facts: {profile: '9 years of Linux experience'}};
  const ordinaryAnswer = await answererFor({batch, site: 'https://site.example', token: 't', fetchImpl: s.fetchImpl});
  let delayedAnswer;
  const isAt = (body, url) => String(body?.url || '').split('#')[0] === url;
  const results = [];
  const answer = async body => {
    if (isAt(body, firstUrl)) { delayedAnswer = await ordinaryAnswer(body); return firstAnswer.promise; }
    if (isAt(body, secondUrl)) {
      const currentAnswer = await ordinaryAnswer(body);
      firstAnswer.resolve(delayedAnswer);
      return currentAnswer;
    }
    return {answers: [], usd: 0};
  };
  const tell = {result: async row => { results.push(row); return {}; }, reserve: async id => ({ok: true, attempt: `attempt-${id}`}),
    stopped: async () => false, stepper: () => async () => false, over: async () => false, costMicro: () => 0};
  const run = autoAll({batch, chromium,
    extensionDir: EXTENSION_DIR, tell, client: siteClient({site: 'https://site.example', token: 't', fetchImpl: s.fetchImpl}), answer,
    extraArgs: [`--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors'], launchOptions: {ignoreHTTPSErrors: true}, jobSeconds: 5, tick: 10});
  await run;
  assert.deepEqual(results.map(row => row.job), ['j6', 'j7']);
  assert.deepEqual([results[0].state, results[0].why], ['not_submitted', 'timeout']);
  assert.notEqual(results[1].why, 'needs_review', 'the earlier written answer does not mark the next job for review');
});
