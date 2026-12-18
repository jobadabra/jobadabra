// The job id in a form's query string (app-core/src/job-id.js): a whole-value match finds the tracked job on any host; a tracking value matches no job, never a wrong one.
import assert from 'node:assert/strict';
import test from 'node:test';
import {byQueryId, queryIdsOf, sameQueryId} from '../src/job-id.js';

const jobs = [{url: 'https://careers.example.org/?job=7712345', title: 'SRE'}, {url: 'https://jobs.example.com/acme/17345678901', title: 'Data'}];

test('a form whose job id sits in its query string finds its tracked job, on any host', () => {
  assert.deepEqual(queryIdsOf('https://careers.example.org/apply?lang=en&job=7712345'), ['7712345']);
  assert.equal(byQueryId(jobs, 'https://careers.example.org/apply?lang=en&job=7712345').title, 'SRE');
  assert.equal(byQueryId(jobs, 'https://apply.example.net/form?opening=7712345&src=x').title, 'SRE', 'the same id on another host');
  assert.equal(sameQueryId('https://a.example/?id=0a1b2c3d-1111-2222-3333-444455556666', 'https://b.example/jobs/0a1b2c3d-1111-2222-3333-444455556666/apply'), true);
});

test('an id-shaped tracking value that matches no tracked job is a miss, never another job', () => {
  assert.equal(byQueryId(jobs, 'https://careers.example.org/?ts=1734567890'), null, 'a timestamp matches no job');
  assert.equal(byQueryId(jobs, 'https://careers.example.org/?utm_id=734567'), null, 'a substring of another job\'s id is no match');
  assert.equal(byQueryId(jobs, 'https://careers.example.org/?ref=17345678'), null, 'nor a prefix of a longer number');
  assert.equal(byQueryId(jobs, 'https://careers.example.org/?lang=en&page=2'), null, 'a short number or a word is no id');
  assert.equal(byQueryId(jobs, 'not an address'), null);
});
