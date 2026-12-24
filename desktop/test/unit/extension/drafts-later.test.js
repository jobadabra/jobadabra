// The drafted answers of a form fill last, in the same fill: after the check the app runs meanwhile, and never typed when that check did not come back.
// Guard: privacy — a draft nobody checked says more of the person than they saved, and the fill must not end (so nothing is sent) before the check has.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {handleExtension} from '../../../shared/app-core/extension.js';
import {AI, QUESTION, run} from '../../helpers/fill-tab.js';

const DRAFTED = {field: 'k', label: 'Describe your experience', type: 'textarea', required: true}, form = [QUESTION, DRAFTED];
const draft = use => ({field: 'k', value: 'One year with it.', category: 'written', confidence: 'medium', use});
const ai = () => ({...AI, answers: [...AI.answers, {field: 'k', value: '', category: 'written', use: 'kind'}], drafts_later: {id: 'check-1', offers: [draft('propose')]}});
const typedAt = (fills, field) => fills.map(([answers]) => answers.find(answer => answer.field === field && answer.value)?.use || '');

test('every other answer fills first; the checked draft fills last, before the fill is reported', async () => {
  const {fills, requests, calls, steps, result, session} = await run({}, {form, ai: ai(), drafts: {answers: [draft('fill')], usd: 0.04}});
  const asked = requests.filter(each => each.path === '/extension/answer');
  assert.equal(asked[0].body.drafts_later, true);
  assert.equal(asked[1].body.drafts, 'check-1');
  assert.deepEqual([asked.length, typedAt(fills, 'k')], [2, ['', '', 'fill']]);
  assert.ok(calls.lastIndexOf('fill') < calls.indexOf('/extension/run'), 'the fill ends after the draft is in');
  assert.ok(steps.includes('AI is checking the remaining fields…'), 'the wait is shown');
  assert.equal(Math.round(result.usd * 100), 6, 'the cost of the check is in the fill\'s cost');
  const kept = Object.entries(session).find(([key]) => key.startsWith('fill:'))[1].ai;
  assert.deepEqual([kept.drafts_later, kept.answers.find(answer => answer.field === 'k').use], [undefined, 'fill'], 'a second fill takes the checked draft');
});

test('a check that does not come back: the draft is offered, never typed', async () => {
  const {fills, result} = await run({}, {form, ai: ai()});
  assert.deepEqual(typedAt(fills, 'k'), ['', '', 'propose']);
  assert.equal(result.aiError ?? null, null);
});

test('answers kept from the last fill still take their draft ("Fill anyway")', async () => {
  const kept = {'fill:719': {url: 'https://forms.example.test/apply', ai: ai(), test: false, asked: ['q', 'k']}};
  const {fills, requests} = await run({force: true}, {form, cache: kept, drafts: {answers: [draft('fill')], usd: 0}});
  assert.deepEqual([requests.filter(each => each.path === '/extension/answer').map(each => each.body.drafts), typedAt(fills, 'k').at(-1)], [['check-1'], 'fill']);
});

const LONG = 'I ran the clusters at Example Labs for one year, with alerts, backups and the on-call handbook for two teams.';
const kitAnswers = [{field: 'q', question: QUESTION.label, answer: 'In one month', needs_review: false, category: 'normal', declares: 'none'}, {field: 'k', question: DRAFTED.label, answer: LONG, needs_review: false, category: 'normal', declares: 'none'}];
const kitRun = (scenario, options = {}) => run({kitAnswers, hasKit: true, ...options}, {form, ...scenario});
const checkedKit = {...draft('fill'), value: LONG, category: 'normal'};

test('a text from the application kit waits for the same check; its short answers do not', async () => {
  const {fills, requests, result} = await kitRun({ai: {answers: [], eligible: true, usd: 0, drafts_later: {id: 'check-2', offers: []}}, drafts: {answers: [checkedKit], usd: 0.04}});
  const asked = requests.filter(each => each.path === '/extension/answer').map(each => each.body);
  assert.deepEqual([asked.length, asked[0].fields, asked[0].kit_drafts], [2, [], [{field: 'k', label: DRAFTED.label, type: 'textarea', value: LONG}]], 'nothing else to ask: the check alone');
  assert.deepEqual([typedAt(fills, 'q')[0] !== undefined, typedAt(fills, 'k')], [true, ['', 'fill']]);
  assert.equal(fills[0][0].find(answer => answer.field === 'q').value, 'In one month');
  assert.equal(fills.at(-1)[0][0].source, 'kit', 'the record still says where the text came from');
  assert.equal(result.usd, 0.04);
});

test('with other questions open, the kit\'s texts go with that one ask', async () => {
  const more = {field: 'z', label: 'Team size', type: 'text', required: false};
  const {requests, fills} = await kitRun({form: [...form, more], ai: {answers: [{field: 'z', value: 'Six', confidence: 'high'}], eligible: true, usd: 0, drafts_later: {id: 'check-3', offers: []}}, drafts: {answers: [checkedKit], usd: 0}});
  const asked = requests.filter(each => each.path === '/extension/answer').map(each => each.body);
  assert.deepEqual([asked.length, asked[0].fields.map(each => each.field), asked[0].kit_drafts.length, typedAt(fills, 'k').at(-1)], [2, ['z'], 1, 'fill']);
});

test('a kit text nothing could check is offered: the AI off, its call failed, an app that knows no such check', async () => {
  const last = async (scenario, options) => typedAt((await kitRun(scenario, options)).fills, 'k').at(-1);
  assert.deepEqual([await last({}, {useAI: false}), await last({aiError: true}), await last({ai: {answers: [], eligible: true, usd: 0}})], ['propose', 'propose', 'propose']);
});

test('the whole way, the extension\'s fill against the app\'s own entry: the new draft and the kit\'s text are typed after one check', async () => {
  const SAVED = 'Ran the clusters at Example Labs for one year', calls = [], more = {field: 'z', label: 'Describe your team', type: 'textarea', required: true};
  const reply = value => ({stop_reason: 'end_turn', usage: {billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify(value)}]});
  const aiClient = {messages: {create: async args => {
    const drafts = args.output_config.format.schema.properties.drafts;
    calls.push(drafts ? 'check' : 'answers');
    return reply(drafts ? {drafts: JSON.parse(args.messages[0].content).drafts.map(({id}) => ({id, claims: [{claim: 'one year', line: SAVED, says: 'supported'}], missing: [], honest: '', honest_lines: []}))}
      : {eligible: true, eligibility_note: '', answers: [{field: 'z', value: 'We were two teams.', confidence: 'high', note: '', category: 'written', use: 'fill'}]});
  }}};
  const env = {PROFILE_TEXT: 'Lives in Lisbon', ANSWERS_TEXT: `- ${SAVED}`, EXTENSION_TOKEN: 't', aiClient, store: {findJob: async () => null, kit: async () => null}};
  const app = body => handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {authorization: 'Bearer t', 'content-type': 'application/json'}, body: JSON.stringify(body)}), env);
  const both = await kitRun({form: [...form, more], app});
  assert.deepEqual([calls, typedAt(both.fills, 'z').at(-1), typedAt(both.fills, 'k').at(-1)], [['answers', 'check'], 'fill', 'fill']);
  calls.length = 0;
  const alone = await kitRun({app});
  assert.deepEqual([calls, typedAt(alone.fills, 'k').at(-1)], [['check'], 'fill'], 'a form the kit covers whole');
});
