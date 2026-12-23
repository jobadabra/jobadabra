// A form the kit was drafted from needs no Claude call: the kit covers its questions (even the optional ones it
// left empty on purpose) and the contact details and CV come from the app. Claude gets only what nothing answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadJsdom, openPage} from './helpers/page.js';

// The live form, as window.__jobadabraDescribeForm reads it (the Anthropic form's shape).
const FORM = [
  {field: 'first_name', label: 'First Name', type: 'text', required: true}, {field: 'last_name', label: 'Last Name', type: 'text', required: true},
  {field: 'email', label: 'Email', type: 'email', required: true}, {field: 'phone', label: 'Phone', type: 'tel'},
  {field: 'resume', label: 'Resume/CV', type: 'file', required: true},
  {field: 'question_15024092008', label: 'Are you open to relocation for this role?', type: 'combobox', required: true},
  {field: 'question_15024095008', label: '(Optional) Personal Preferences', type: 'text'},
  {field: 'question_15024101008', label: 'Additional Information', type: 'textarea'},
  {field: 'question_99', label: 'A question the kit never saw', type: 'text', required: true},
];
const KIT = [{field: 'question_15024092008', answer: 'Yes'}, {field: 'question_15024095008', answer: ''}, {field: 'question_15024101008', answer: ''}];

async function run({page, kit = KIT, onFill, answersFor, acceptConsents = true} = {}) {
  const calls = [], steps = [];
  globalThis.navigator ??= {userAgent: 'node-test'};  // Node 20 (CI) has no navigator; flow.js logs the user agent
  globalThis.chrome = {
    runtime: {getManifest: () => ({version: 'test'})},
    storage: {session: {get: async () => ({}), set: async () => {}}, local: {get: async () => ({})}},
    scripting: {executeScript: async ({func, args}) => {
      if (!func) return [{}];
      const window = {__jobadabraDescribeForm: settled => page ? page.__jobadabraDescribeForm(settled) : FORM, __jobadabraCheckboxQuestions: () => page?.__jobadabraCheckboxQuestions() || [], __jobadabraPageText: () => '',
        __jobadabraProfileEntries: rows => rows.filter(r => ['first_name', 'last_name', 'email', 'phone'].includes(r.field)).map(r => ({field: r.field})),
        __jobadabraExtensionFill: (list, ...args) => {
          calls.push({path: 'page fill', fields: list.map(a => a.field)});
          if (page && list.length) return page.__jobadabraExtensionFill(list, ...args);
          onFill?.();
          return {filled: 5, todo: []};
        }, __jobadabraArmedCount: () => 0};
      globalThis.window = window;
      return [{result: await func(...(args || []))}];
    }},
  };
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname, request = init?.body ? JSON.parse(init.body) : null;
    calls.push({path, body: request});
    const answers = path === '/extension/answer' ? answersFor?.(request.fields) || [] : [];
    const body = path === '/extension/me' ? {contact: {first_name: 'Ada'}, acceptConsents} : {answers, eligible: true, usd: 0.03};
    return new Response(JSON.stringify(body), {status: 200});
  };
  const {fillTab} = await import(`../../extension/flow.js?${Math.random()}`);
  await fillTab({id: 1, url: 'https://job-boards.greenhouse.io/anthropic/jobs/5114768008'}, {workerUrl: 'http://127.0.0.1:47111', token: 't', clickDropdowns: false},
    {kitAnswers: kit.map(({field, answer, declares = 'none'}) => ({field, answer, question: field, declares})), useAI: true, hasKit: true, onStep: text => steps.push(text)});
  return {calls, steps};
}

test('with a kit, only the question nothing answers goes to Claude: not the contact details, the CV or the kit\'s empty optionals', async () => {
  const {calls} = await run();
  const asked = calls.filter(call => call.path === '/extension/answer');
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].body.fields.map(f => f.field), ['question_99']);
  // The contact details were fetched before deciding what to ask.
  assert.ok(calls.findIndex(call => call.path === '/extension/me') < calls.findIndex(call => call.path === '/extension/answer'));
  // Instant: the page is filled from the kit before Claude is even asked; Claude's answers go in afterwards.
  const order = calls.map(call => call.path).filter(path => ['page fill', '/extension/answer'].includes(path));
  assert.deepEqual(order, ['page fill', '/extension/answer']);
});

const JSDOM = await loadJsdom();
const ashbyForm = `<form>
  <label for="name">Name</label><input id="name" value="Fixture Candidate" required>
  <label for="location">Location</label><input id="location" required>
  <fieldset><legend>Can you work here?</legend>
    <label><input type="radio" name="work" value="yes" required> Yes</label>
    <label><input type="radio" name="work" value="no"> No</label></fieldset>
  <fieldset><legend>Which tools do you use? *</legend>
    <label><input type="checkbox" id="tools-a"> Linux</label>
    <label><input type="checkbox" id="tools-b"> Git</label>
    <label hidden><input type="checkbox" id="tools-hidden" checked> Hidden tool</label></fieldset>
  <fieldset><legend>Which tools do you use?</legend>
    <label><input type="checkbox" id="extra-a"> Python</label>
    <label><input type="checkbox" id="extra-b"> SQL</label></fieldset>
  <fieldset><legend>Prior platforms</legend>
    <label><input type="checkbox" id="past-a" checked> Mac</label>
    <label><input type="checkbox" id="past-b"> Windows</label></fieldset>
  <fieldset><legend>Application preferences</legend>
    <label><input type="checkbox" id="newsletter"> Newsletter</label>
    <label><input type="checkbox" id="agree" required> I agree to the privacy notice</label></fieldset>
  <label for="current">City</label><input id="current" required>
  <label for="preferred">City</label><input id="preferred">
  <label hidden>City<input id="hidden-city" required></label>
</form>`;

test('Ashby-shaped kit pass asks once per visible open question and counts required and optional separately', {skip: !JSDOM}, async () => {
  const page = openPage(JSDOM, ashbyForm, {url: 'https://jobs.ashbyhq.com/fixture/application'});
  const {calls, steps} = await run({page, kit: [], acceptConsents: false,
    onFill: () => { page.document.getElementById('location').value = 'Fixture city'; },
    answersFor: fields => [{field: fields.find(row => row.options?.includes('Python')).field, value: 'Python && SQL', use: 'fill'}]});
  const asks = calls.filter(item => item.path === '/extension/answer').map(item => item.body.fields);
  assert.equal(asks.length, 1);
  const groups = asks[0].filter(row => row.type === 'checkbox-group');
  assert.deepEqual(groups.map(row => [row.options, !!row.required]), [[['Linux', 'Git'], true], [['Python', 'SQL'], false]]);
  assert.equal(new Set(groups.map(row => row.field)).size, 2, 'separate groups with the same question label');
  assert.ok(groups.every(row => row.multiple), 'each checkbox group can accept several choices');
  assert.deepEqual(asks[0].filter(row => row.type !== 'checkbox-group').map(row => row.field), ['radio:work', 'newsletter', 'current', 'preferred']);
  assert.equal(steps[2], 'AI is answering 3 required and 3 optional questions…');

  assert.equal(page.document.getElementById('extra-a').checked, true);
  assert.equal(page.document.getElementById('extra-b').checked, true);
  assert.equal(page.document.getElementById('tools-a').checked, false);
  assert.equal(page.document.getElementById('tools-b').checked, false);
  assert.equal(page.document.getElementById('agree').checked, false);
});

test('the kit never types a declaration about the person, and a short answer of an older kit goes to the answer call too', async () => {
  const {fillableKit} = await import('../../extension/tab-pages.js');
  const asked = async declares => (await run({kit: [{field: 'question_15024092008', answer: 'No', declares}]})).calls.find(call => call.path === '/extension/answer')?.body.fields.map(f => f.field) || [];
  for (const declares of ['person', 'worked_here', 'first_heard', '']) assert.ok((await asked(declares)).includes('question_15024092008'), declares);
  assert.ok(!(await asked('none')).includes('question_15024092008'), 'an ordinary kit answer is typed as before');
  assert.deepEqual(fillableKit([{field: 'a', answer: 'x'.repeat(201)}, {field: 'b', answer: ''}, {field: 'c', answer: 'No', category: 'normal'}]).map(each => each.field), ['a', 'b']);
});
