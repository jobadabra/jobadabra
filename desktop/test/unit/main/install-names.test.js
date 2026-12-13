// What an install calls itself for its e-mails (lib/install-names.js): name · role · city, and the computer's name; a missing part is left out. Stand-in storage.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {installNames as namesOf, readDetailsWith} from '../../../lib/install-names.js';

const storage = (search = {target_roles: [{title: 'DevOps Engineer'}, {title: 'SRE'}]}) => ({readText: () => JSON.stringify(search)});
const installNames = (person, {details, ...more}) => { readDetailsWith(details); return namesOf(person, more); };
const computer = () => 'Alex\'s MacBook';

test('name · first role · city, on this computer', async () => {
  assert.deepEqual(await installNames(storage(), {details: async () => ({first_name: 'Alex', last_name: 'Example', location: 'Geneva, Switzerland', phone: '+41 00'}), computer}),
    {profile: 'Alex Example · DevOps Engineer · Geneva', computer: 'Alex\'s MacBook'});
});

test('a part that is missing or cannot be read is left out', async () => {
  assert.equal((await installNames(storage({}), {details: async () => ({full_name: 'Alex Example'}), computer})).profile, 'Alex Example');
  assert.equal((await installNames({readText: () => { throw new Error('no file'); }}, {details: async () => { throw new Error('offline'); }, computer})).profile, '');
});

test('a slow profile (Notion) does not hold the save: what is known goes now, and the name goes with the next one', async () => {
  const person = storage(); let answer;
  const details = () => new Promise(resolve => { answer = resolve; });
  assert.equal((await installNames(person, {details, computer, waitMs: 1})).profile, 'DevOps Engineer');
  answer({full_name: 'Alex Example'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await installNames(person, {details, computer})).profile, 'Alex Example · DevOps Engineer');
});

test('the profile is read once an hour, not for every e-mail', async () => {
  const person = storage(); let reads = 0;
  const details = async () => { reads++; return {full_name: `Alex ${reads}`}; };
  await installNames(person, {details, computer, now: 0}); await installNames(person, {details, computer, now: 1000});
  assert.equal(reads, 1);
  assert.match((await installNames(person, {details, computer, now: 2 * 60 * 60 * 1000})).profile, /Alex 2/);
});
