// The journey of A80b (21 Dec 2026, met live), from the restart to the page: a form's survey answers, filled from what the person saved, are filled again after an update restarted the app.
// The extension's own page scripts, the page reader, the kept forms and the answer route; only the AI is stood in. Fictional answers, no Submit.
import {DEMOGRAPHIC_INSTRUCTIONS} from '../src/demographic-check.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {loadJsdom, openPage} from './helpers/page.js';
import {createKeptForms} from '../../desktop/lib/kept-forms.js';
import {handoffOf} from '../../desktop/ready-fill/live.mjs';
import {handleExtension} from '../src/extension.js';

const JSDOM = await loadJsdom(), JOB = 'https://jobs.example.test/role-1', QUESTION = 'Which communities do you belong to?', OPTIONS = ['Veteran', 'Parent', 'None of the above'];
const HTML = `<form><fieldset><legend>${QUESTION}</legend>${OPTIONS.map((name, at) => `<label><input type="checkbox" name="comm" value="c${at}"> ${name}</label>`).join('')}</fieldset><button>Send</button></form>`;
const ticked = window => [...window.document.querySelectorAll('[name=comm]')].filter(box => box.checked).map(box => box.parentElement.textContent.trim());
const read = window => handoffOf({send: async (method, {expression} = {}) => (method === 'Runtime.evaluate' ? {result: {value: JSON.parse(JSON.stringify(window.eval(expression)))}} : {cookies: []})});

test('scenario: a survey question filled from the saved answers, then an update: the reopened form is ticked again, with no AI call', {skip: JSDOM ? false : 'jsdom is not installed here'}, async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-survey-'));
  let kept = createKeptForms(folder), calls = 0;
  const aiClient = {messages: {create: async request => {
    // The second reading of who the person is (demographic-check.js): their line states it. `calls` counts the form asks.
    if (request.system === DEMOGRAPHIC_INSTRUCTIONS) return {stop_reason: 'end_turn', usage: {billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify({verdicts: JSON.parse(request.messages[0].content).answers.map(x => ({id: x.id, line: 'Communities: None of the above', says: 'saved'}))})}]};
    calls += 1;
    const [{field}] = JSON.parse(request.messages[0].content.match(/<form_fields>\n(.*)\n<\/form_fields>/s)[1]);
    return {stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1, billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
      answers: [{field, value: 'None of the above', use: 'fill', confidence: 'high', note: '', category: 'demographic', fact: 'other_saved', link_box: 'none', declares: 'none', source: ''}]})}]};
  }}};
  const env = {EXTENSION_TOKEN: 'fictional', aiClient, PROFILE_TEXT: 'Communities: None of the above', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: {findJob: async () => null},
    nightAnswers: (page, fields) => kept.answersFor(page, fields, JOB), onKeptChecked: (page, checked) => { kept.markChecked(page, checked, JOB); }, onAsked: (page, said) => { kept.noteAsked(page, said, JOB); }};
  // One opening of the form: its question is asked through the app's route, and the extension fills the page with what came back.
  async function opened() {
    const window = await openPage(JSDOM, HTML), url = `${window.location.origin}${window.location.pathname}#jobpilotto-fill=s1`;
    const fields = window.__jobadabraCheckboxQuestions().map(({field, label, type, options, multiple}) => ({field, label, type, options, multiple}));
    const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'}, body: JSON.stringify({url, fields})}), env);
    const {trace} = await window.__jobadabraExtensionFill((await response.json()).answers, {}, null, '', false);
    return {window, url, trace};
  }
  const first = await opened();
  assert.deepEqual([ticked(first.window), calls], [['None of the above'], 1], 'the first fill ticked it');
  kept.save('s1', JOB, {...await read(first.window), url: first.url.split('#')[0]});
  kept = createKeptForms(folder);   // the update: a new app, a new page
  const again = await opened();
  assert.deepEqual([ticked(again.window), calls], [['None of the above'], 1], 'filled again, from the record');
  assert.equal(kept.offeredAgain({pageUrl: again.url, trace: again.trace}, JOB), 0, 'nothing to report');
  fs.rmSync(folder, {recursive: true, force: true});
});
