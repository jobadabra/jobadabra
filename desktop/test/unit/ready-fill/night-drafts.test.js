// The nightly run checks the drafted answers too, the kit's own texts among them: one check a form, ended before the first reply (the container's way to the AI closes with it).
// Guard: privacy — an unchecked draft sent at night says more of the person than they saved, with nobody there to read it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as beside from '../../../shared/app-core/drafts-beside.js';
import * as engine from '../../../shared/app-core/extension.js';
import {createAnswerer, engineOf} from '../../../ready-fill/night-ai.mjs';

const LINE = 'Kubernetes: used at Northwind Labs for about one year', DRAFT = 'I ran Kubernetes at Northwind Labs for about one year.';
const KIT = {field: 'proud', label: 'A project you are proud of', type: 'textarea', value: 'I built the nightly backups at Northwind Labs and wrote the handbook the on-call team still uses today, on my own.'};
const batch = {jobs: [{id: 'j', url: 'https://jobs.example.test/1', title: 'Engineer', company: 'Example', kit: {answers: []}}], facts: {profile: 'Lives in Lisbon', standard: `## Experience\n- ${LINE}`}};

test('one check a form: a carried draft is typed, a kit text nothing carries is left to the person', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const params = JSON.parse(init.body), drafts = params.output_config.format.schema.properties.drafts;
    calls.push(drafts ? 'check' : 'answers');
    const value = drafts ? {drafts: JSON.parse(params.messages[0].content).drafts.map(({id, text}) => ({id, missing: [], honest: '', honest_lines: [], claims: [text === DRAFT ? {claim: 'one year', line: LINE, says: 'supported'} : {claim: 'on my own', line: '', says: 'unsupported'}]}))}
      : {eligible: true, eligibility_note: '', answers: [{field: 'k', value: DRAFT, confidence: 'high', note: '', category: 'written', use: 'fill'}]};
    return new Response(JSON.stringify({stop_reason: 'end_turn', usage: {}, content: [{type: 'text', text: JSON.stringify(value)}]}), {status: 200});
  };
  const answer = createAnswerer({batch, site: 'https://site.example', token: 't', fetchImpl, ...engineOf(engine, beside)}), url = batch.jobs[0].url;
  const first = await answer({url, fields: [{field: 'k', label: 'Your Kubernetes experience', type: 'textarea', required: true}], page_text: '', drafts_later: true, kit_drafts: [KIT]});
  assert.deepEqual([calls, first.answers.find(each => each.field === 'k').value], [['answers', 'check'], DRAFT]);
  const second = await answer({url, drafts: first.drafts_later.id});
  assert.deepEqual([second.answers.map(each => [each.field, each.value, each.use]), calls.length], [[['proud', '', 'kind']], 2]);
  const alone = await answer({url, fields: [], drafts_later: true, kit_drafts: [KIT]});
  assert.equal((await answer({url, drafts: alone.drafts_later.id})).answers[0].use, 'kind', 'a form the kit covers whole');
  assert.equal((await answer({url, drafts: 'gone'})).answers, undefined, 'a check it does not hold: the extension offers its own copy');
});
