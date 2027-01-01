// Two computers of one person and one job, with the real send owner on each: the job is sent once, and a "No" names its attempt. Never our real site.
// Why (1 Jan 2027, Backup's probe): without the job's name on the Send, a second computer got a permit for a job the first had already sent and confirmed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSendOwner} from '../lib/send-owner.js';

const JOB = 'https://jobs.example.test/handover';
/** Our site as far as this needs it: one claim per job name, whichever computer asks. */
function site() {
  const claims = new Map(), heard = [];
  const call = async (_, body) => {
    heard.push(body);
    if (body.do !== 'send') return {ok: true, turn: 1};
    const held = body.urlKey && claims.get(body.urlKey);
    if (held && held !== body.attempt) return {ok: false, status: 409, error: 'already', sent: {state: 'submitted', ended: 'confirmed'}};
    if (body.urlKey) claims.set(body.urlKey, body.attempt);
    return {ok: true, claim: 'claim-1'};
  };
  return {call, heard};
}
function computer(ours) {
  const kept = {}, storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
  return createSendOwner(storage, {site: ours.call, on: () => true, there: () => false, copy: () => true, awake: () => true, keyOf: async () => 'job-name-1', now: () => 1000, log: () => {}});
}
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test('scenario: one computer sends and confirms a job, then the other asks to send it: refused, as already sent', async () => {
  const ours = site(), first = computer(ours), second = computer(ours);
  assert.equal((await first.ask(JOB, 'attempt-a', {person: true})).ok, true);
  first.tell(JOB, 'attempt-a', 'confirmed');
  await settle();
  assert.deepEqual(await second.ask(JOB, 'attempt-b', {person: true}), {ok: false, why: 'sent'});
});

test('scenario: "was it sent? No" reaches our site naming the attempt the person was asked about', async () => {
  const ours = site(), first = computer(ours);
  await first.ask(JOB, 'attempt-a', {person: true});
  first.saidNo(JOB, 1000, 'attempt-a');
  await settle();
  assert.equal(ours.heard.filter(body => body.do === 'answer').at(-1).attempt, 'attempt-a');
});

// Why (1 Jan 2027, the copy goes live for reading first): with a yes to the copy, a job with no link of its own would have waited for good in Full automation, and the person's yes would have changed what is sent.
test('scenario: with a yes to the account\'s copy, which is for reading only, Full automation sends as before and no job link reaches the site', async () => {
  const ours = site(), kept = {storeConsent: {yes: {version: 3, at: '2027-01-01T00:00:00.000Z'}}};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
  const app = createSendOwner(storage, {site: ours.call, on: () => true, there: () => false, awake: () => true, keyOf: async () => 'job-name-1', now: () => 1000, log: () => {}});
  assert.equal((await app.ask(JOB, 'attempt-a')).ok, true);
  app.tell(JOB, 'attempt-a', 'confirmed');
  await settle();
  assert.equal(ours.heard.some(body => body.urlKey), false);
});
