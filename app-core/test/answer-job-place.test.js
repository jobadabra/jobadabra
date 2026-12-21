// A153, 22 Dec 2026 (met live on 0.9.88): a job that is only a search match, not yet an application, reached the answer call with no place although its record says "Berlin; Germany",
// so "the country you are applying to" had no country and the work-rights table could not settle it. The place of the match is used when the store has no application for the address.
import test from 'node:test';
import assert from 'node:assert/strict';
import { answerContext } from '../src/extension.js';

const URL_ = 'https://jobs.example.test/apply/7';
const env = (over = {}) => ({ PROFILE_TEXT: 'p', ANSWERS_TEXT: '', store: { findJob: async () => null, kit: async () => null }, ...over });

test('a job known only as a search match gives its place to the answer call', async () => {
  const { found } = await answerContext(env({ jobPlace: async (url) => (url === URL_ ? 'Berlin; Germany' : '') }), URL_);
  assert.equal(found?.location, 'Berlin; Germany');
});

test('an application\'s own place is kept; with no place anywhere the job stays unknown, as before', async () => {
  const app = { id: 'a1', title: 'SRE', company: 'Acme', location: 'Zurich', stage: 'Applying', url: URL_ };
  const kept = await answerContext(env({ store: { findJob: async () => app, kit: async () => null }, jobPlace: async () => 'Berlin; Germany' }), URL_);
  assert.equal(kept.found.location, 'Zurich');
  const none = await answerContext(env({ jobPlace: async () => '' }), URL_);
  assert.equal(none.found, null);
});
