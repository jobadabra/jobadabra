// Journey: a job's place goes from the person's store into the batch and on to the server's answers. A made-up job and form; a fake model.
// Why (31 Dec 2026, a measured run): "do you live where this role is?" stayed a suggestion on our server, which was never told the job's place.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {answerForm} from '../../app-core/src/extension.js';
import {buildBatch} from '../lib/ready-batch.js';
import {createAnswerer} from '../ready-fill/night-ai.mjs';

test('a job with a place: the batch carries it and our server types the residence answer', async () => {
  const url = 'https://forms.example.test/apply', home = 'Lives in Zurich, Switzerland.';
  const {batch} = await buildBatch([{code: 'j', url, title: 'Engineer', company: 'Example', fit: 80}], {
    store: {findJob: async () => ({id: 'j', location: 'Zurich, Switzerland'}), kit: async () => ({answers: []})},
    me: async () => ({contact: {}, resume: {data: 'CV'}}), facts: async () => ({profile: `# Alex Example\n${home}`})});
  const reply = body => ({ok: true, json: async () => ({stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}, content: [{type: 'text', text: JSON.stringify(body)}]})});
  const site = async (_, {body}) => {
    const request = JSON.parse(body), verdicts = request.output_config.format.schema.properties.verdicts;
    if (!verdicts) return reply({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers: [{field: 'live', value: 'Yes', confidence: 'high', note: '', category: 'knockout', use: 'propose', fact: 'home_location', link_box: 'none', first_heard: false, declares: 'none', source: home}]});
    return reply({verdicts: verdicts.items.properties.states ? JSON.parse(request.messages[0].content).map(item => ({id: item.id, states: item.job_place ? 'yes' : 'unsure'})) : []});
  };
  const answer = createAnswerer({batch, site: 'https://site.example', token: 't', answerForm, fetchImpl: site, log: {log: () => {}, error: () => {}}});
  const done = await answer({url, page_text: '', fields: [{field: 'live', label: 'Do you currently reside in the location specified for this role?', type: 'select', options: ['Yes', 'No']}]});
  assert.equal(done.answers[0].use, 'fill');
});
