// Journey: a drafted identity or bank number stays on this computer: the batch for our servers leaves it out. A made-up job and kit. The answer call and the page's kit: app-core/test/private-answers.test.js.
// Why (31 Dec 2026, found by reading): nothing kept a drafted number out of a form or out of the batch.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildBatch} from '../lib/ready-batch.js';

test("a drafted bank number does not travel to our servers; the other drafts do", async () => {
  const answers = [{field: 'i', question: 'IBAN', answer: 'CH93 0076'}, {field: 'n', question: 'Notice period', answer: '3 months'}];
  const {batch} = await buildBatch([{code: 'j', url: 'https://forms.example.test/apply', title: 'Engineer', company: 'Example', fit: 80}], {
    store: {findJob: async () => ({id: 'j'}), kit: async () => ({answers})}, me: async () => ({contact: {}, resume: {data: 'CV'}}), facts: async () => ({})});
  assert.deepEqual(batch.jobs[0].kit.answers.map(each => each.question), ['Notice period']);
});
