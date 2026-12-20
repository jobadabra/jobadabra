// Guard: privacy — without it the whole Profile, the CV facts and the kit can leave with an answer, to the extension in our cloud browser (20 Dec 2026, Claude's review of #5006: answerForm's result carried them).
// Checked with marker values, not field names. The cover letter is in the reply on purpose: the fill types it.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import {answerForm} from '../src/extension.js';
import {createAnswerer} from '../../desktop/ready-fill/night-ai.mjs';

const URL_ = 'https://jobs.example.test/apply/7';
const fields = [{field: 'notice', label: 'Notice period', type: 'text'}];
const MARK = {profile: 'MARK-PROFILE', standard: 'MARK-STANDARD', search: 'MARK-SEARCH', cvFacts: 'MARK-CVFACTS', kit: 'MARK-KIT', mine: 'MARK-MINE'};
const kitAnswers = [{question: 'Why us?', answer: MARK.kit}];
const reply = {content: [{type: 'text', text: JSON.stringify({eligible: true, eligibility_note: '', pay_asks: [], answers: [{field: 'notice', value: 'Two months', confidence: 'high', note: '', category: 'normal', use: 'fill', fact: 'none'}]})}],
  stop_reason: 'end_turn', model: 'claude-sonnet-5-5', usage: {input_tokens: 9, output_tokens: 8}};

// The AI was given every marker it should read (else the test proves nothing), and the reply holds none of them.
function holdsNone(sent, given, names) {
  for (const name of names) assert.ok(given.includes(MARK[name]), `the ask reads ${name}`);
  for (const [name, value] of Object.entries(MARK)) assert.ok(!sent.includes(value), `${name} is in the reply`);
  assert.ok(sent.includes('Two months'), 'the answer itself is there');
}

test("the app's reply to the extension holds the answers and nothing they rest on", async () => {
  const asks = [], recorded = [];
  const env = {EXTENSION_TOKEN: 'ext-secret', PROFILE_TEXT: MARK.profile, ANSWERS_TEXT: MARK.standard, SEARCH_TEXT: MARK.search, CV_FACTS_TEXT: MARK.cvFacts,
    store: {findJob: async () => ({id: 'j1', title: 'SRE', company: 'Acme', url: URL_}), kit: async () => ({answers: kitAnswers, cover_letter: 'Dear Acme'}), jobAnswers: async () => [{question: 'Team size?', answer: MARK.mine}]},
    aiClient: {messages: {create: async params => { asks.push(params); return reply; }}}, onAsked: async (url, said) => recorded.push(said)};
  const response = await worker.fetch(new Request('https://bot.test/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer ext-secret', 'content-type': 'application/json'}, body: JSON.stringify({url: URL_, fields})}), env, {});
  assert.equal(response.status, 200);
  holdsNone(await response.text(), JSON.stringify(asks), Object.keys(MARK));
  assert.ok(recorded[0].facts.length, 'the app still records what the answers rest on, as fingerprints');
});

test("the night's reply to the extension in the cloud browser holds the answers and nothing they rest on", async () => {
  const asks = [];
  const batch = {facts: {profile: MARK.profile, standard: MARK.standard, search: MARK.search, cvFacts: MARK.cvFacts}, jobs: [{id: 'j1', url: URL_, title: 'SRE', company: 'Acme', kit: {answers: kitAnswers}, letter: 'Dear Acme'}]};
  const answer = createAnswerer({batch, site: 'https://site.test', token: 't', answerForm, fetchImpl: async (url, init) => { asks.push(init.body); return Response.json(reply); }, log: {error() {}}});
  holdsNone(JSON.stringify(await answer({url: URL_, fields, page_text: ''})), asks.join('\n'), ['profile', 'standard', 'search', 'cvFacts', 'kit']);
});
