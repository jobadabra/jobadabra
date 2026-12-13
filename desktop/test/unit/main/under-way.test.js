// Whether an application of a job is under way or sent, so a posting the check finds gone never moves it to Closed (lib/under-way.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {underWay} from '../../../lib/under-way.js';

const JOB = {url: 'https://jobs.example/a', code: 'ab12'};
const of = ({session = null, held = '', night = {ok: false}} = {}) => underWay({}, JOB, {sessions: {byUrl: url => (url === JOB.url ? session : null)}, call: async (_, entity, method) => (method === 'get' ? {id: 'r1'} : held), night: async () => night});

test('a session, a run the hidden browser or our servers hold, and a form the night filled ("Ready to submit") are each under way; nothing of them is not', async () => {
  assert.equal(await of(), false);
  assert.equal(await of({session: {status: 'done', outcome: ''}}), true);
  assert.equal(await of({session: {outcome: 'submitted'}}), true);
  assert.equal(await of({held: '{"version":1,"state":"ready_for_review"}'}), true);
  assert.equal(await of({night: {ok: true, jobs: [{job: 'ab12', state: 'prepared'}]}}), true);
  assert.equal(await of({night: {ok: true, jobs: [{job: 'ab12', state: 'partial'}]}}), true);
  assert.equal(await of({night: {ok: true, jobs: [{job: 'other', state: 'prepared'}, {job: 'ab12', state: 'prepared', cleared_at: 'x'}]}}), false, 'another job, or a form the person deleted');
});
