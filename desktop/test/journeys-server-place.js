// Journey: a job's place goes from the person's store into the batch and on to what our server's answering step reads. A made-up job. What the step then does with it: app-core/test/server-job-place.test.js.
// Why (31 Dec 2026, a measured run): "do you live where this role is?" stayed a suggestion on our server, which was never told the job's place.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildBatch} from '../lib/ready-batch.js';
import {answerEnv} from '../ready-fill/night-ai.mjs';

test("a job's place reaches our server's answering step", async () => {
  const url = 'https://forms.example.test/apply';
  const {batch} = await buildBatch([{code: 'j', url, title: 'Engineer', company: 'Example', fit: 80}], {
    store: {findJob: async () => ({id: 'j', location: 'Zurich, Switzerland'}), kit: async () => ({answers: []})},
    me: async () => ({contact: {}, resume: {data: 'CV'}}), facts: async () => ({})});
  assert.equal((await answerEnv(batch).store.findJob(url)).location, 'Zurich, Switzerland');
});
