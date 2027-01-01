// The server's answers know where a job is, as the app's do (desktop/ready-fill/night-ai.mjs). A made-up person and form; a fake model that answers the home check as its instructions say.
// Why (31 Dec 2026, a measured run): "do you live where this role is?" stayed a suggestion on our server, which was never told the job's place.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {answerForm} from '../src/extension.js';
import {createAnswerer} from '../../desktop/ready-fill/night-ai.mjs';

const URL_ = 'https://forms.example.test/apply', HOME = 'Lives in Zurich, Switzerland.';
const FIELDS = [{field: 'live', label: 'Do you currently reside in the location specified for this role?', type: 'select', options: ['Yes', 'No']}, {field: 'from', label: 'From where do you intend to work?', type: 'text'}];
const said = (field, value) => ({field, value, confidence: 'high', note: '', category: 'knockout', use: 'propose', fact: 'home_location', link_box: 'none', first_heard: false, declares: 'none', source: HOME});
const reply = body => ({ok: true, json: async () => ({stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}, content: [{type: 'text', text: JSON.stringify(body)}]})});
const site = async (_, {body}) => {
  const request = JSON.parse(body), verdicts = request.output_config.format.schema.properties.verdicts;
  if (!verdicts) return reply({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers: [said('live', 'Yes'), said('from', 'Zurich, Switzerland')]});
  if (!verdicts.items.properties.states) return reply({verdicts: []});
  return reply({verdicts: JSON.parse(request.messages[0].content).map(item => ({id: item.id, states: item.job_place ? 'yes' : 'unsure'}))});
};
const ask = async location => {
  const lines = [], batch = {facts: {profile: `# Alex Example\n${HOME}`}, jobs: [{id: 'j', url: URL_, title: 'Engineer', company: 'Example', ...(location === undefined ? {} : {location})}]};
  const answer = createAnswerer({batch, site: 'https://site.example', token: 't', answerForm, fetchImpl: site, log: {log: line => lines.push(line), error: line => lines.push(line)}});
  const done = await answer({url: URL_, fields: FIELDS, page_text: ''});
  return {use: Object.fromEntries(done.answers.map(each => [each.field, each.use])), lines};
};

test("with the job's place a residence question is typed; a question about where they intend to work stays a suggestion", async () => {
  const got = await ask('Zurich, Switzerland');
  assert.deepEqual(got.use, {live: 'fill', from: 'propose'}, got.lines.join('\n'));
  assert.deepEqual(got.lines, ['night AI home answers: stated,not_a_choice:0']);
});

test('without it (an older app) both stay suggestions, and the log names why', async () => {
  const got = await ask(undefined);
  assert.deepEqual(got.use, {live: 'propose', from: 'propose'}, got.lines.join('\n'));
  assert.deepEqual(got.lines, ['night AI home answers: not_stated_no_place,not_a_choice:0']);
});

test('the server run logs how many required answers each origin gave, and hands each answer on with its own', async () => {
  const lines = [], engine = async env => { await env.onAnswer({origins: {a: 'line', b: 'none', c: 'none'}}); return {answers: [{field: 'a', value: '1'}, {field: 'b', value: '2'}, {field: 'd', value: '4'}]}; };
  const answer = createAnswerer({batch: {facts: {profile: 'x'}, jobs: []}, site: 'https://site.example', token: 't', answerForm: engine, log: {log: line => lines.push(line), error: line => lines.push(line)}});
  const got = await answer({url: 'https://forms.example.test/a', fields: [{field: 'a', label: 'A'}]});
  assert.deepEqual(got.answers.map(each => each.origin), ['line', 'none', undefined]);
  assert.deepEqual(lines, ['night AI required answer origins: line=1,none=2']);
});

test('the origin travels too when the drafted answers are checked beside the call', async () => {
  const engine = async env => { await env.onAnswer({origins: {a: 'none'}}); return {answers: [{field: 'a', value: '1'}]}; };
  const answer = createAnswerer({batch: {facts: {profile: 'x'}, jobs: []}, site: 'https://site.example', token: 't', answerForm: engine, drafts: {kitDraftsOf: () => []}, log: {log: () => {}, error: () => {}}});
  const got = await answer({url: 'https://forms.example.test/a', fields: [{field: 'a', label: 'A'}], drafts_later: true});
  assert.deepEqual(got.answers, [{field: 'a', value: '1', origin: 'none'}]);
});
