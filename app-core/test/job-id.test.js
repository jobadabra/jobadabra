// The job id in a form's query string (app-core/src/job-id.js): a whole-value match finds the tracked job on any host; a tracking value matches no job, never a wrong one.
import assert from 'node:assert/strict';
import test from 'node:test';
import {byQueryId, oneNamedRow, queryIdsOf, sameQueryId} from '../src/job-id.js';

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

// Codex on #4931: a value two tracked jobs share (a campaign or referral id) says nothing about which job it is: only a value one tracked job alone carries is its id.
test('a query value two tracked jobs share is no identity; the value one job alone carries decides', () => {
  const shared = [{url: 'https://careers.example.org/?job=8812345&campaign=123456', title: 'A'}, {url: 'https://careers.example.org/?job=9912345&campaign=123456', title: 'B'}];
  assert.equal(byQueryId(shared, 'https://apply.example.org/form?job=9912345&campaign=123456').title, 'B');
  assert.equal(byQueryId(shared, 'https://apply.example.org/form?campaign=123456'), null, 'only a shared value: no job');
  assert.equal(byQueryId(jobs, 'https://apply.example.org/form?ts=1734567890&job=7712345').title, 'SRE', 'a leading tracking value does not hide the id');
  const two = [{url: 'https://a.example/?job=1111111'}, {url: 'https://b.example/?job=2222222'}];
  assert.equal(byQueryId(two, 'https://c.example/?a=1111111&b=2222222'), null, 'two values naming two different jobs: no job');
});

// The store's answers, one query per id with page size 2 (Claude's review on #4931: one capped query let rows sharing a campaign id crowd the job's row out).
test('one answer per id: a single row carrying the id whole names it; two rows, a cut answer or a substring holder name none', () => {
  const job = {id: 'j', url: 'https://careers.example.org/?job=7712345&campaign=123456'}, other = {id: 'o', url: 'https://careers.example.org/?job=6600001&campaign=123456'};
  const form = 'https://apply.example.org/form?campaign=123456&job=7712345';
  assert.equal(oneNamedRow([{results: [job, other], has_more: true}, {results: [job], has_more: false}], form), job);
  assert.equal(oneNamedRow([{results: [job, other], has_more: true}], 'https://apply.example.org/form?campaign=123456'), null, 'a shared value only');
  assert.equal(oneNamedRow([{results: [job], has_more: true}], 'https://apply.example.org/form?job=7712345'), null, 'a cut answer is no proof the row is alone');
  assert.equal(oneNamedRow([{results: [{id: 'x', url: 'https://a.example/jobs/77123456'}], has_more: false}], 'https://apply.example.org/form?job=7712345'), null, 'a substring holder');
});
