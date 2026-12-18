// Guard: data — a filled background form survives a restart on disk: its answers add up across steps, reopen the form with no AI, and a LinkedIn sign-in never lands in the file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {KEEP_DAYS, createKeptForms, keptFormsFor} from '../../../lib/kept-forms.js';

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kept-forms-'));
const text = (id, label, value) => ({id, name: id, type: 'text', label, value});
const read = (url, fields, cookies = [{name: 'sid', value: 'fictional', domain: 'jobs.example.test', path: '/', secure: true, httpOnly: true, expires: -1, size: 9, session: true}]) =>
  ({url, storage: {cookies, origins: []}, snapshot: {fields, files: []}});
const JOB = 'https://jobs.example.test/role-1';
const lock = {seal: text => `sealed:${Buffer.from(text).toString('base64')}`, unseal: sealed => Buffer.from(sealed.slice(7), 'base64').toString()};   // stands in for the Keychain-held key (lib/storage.js seal)

test('the answers of every step add up, the first address is where the form reopens, and a newer value replaces the older', () => {
  let time = 1000;
  const kept = createKeptForms(folder(), {now: () => time, ...lock});
  kept.save('s1', JOB, read('https://jobs.example.test/apply/1?x=1#step', [text('first', 'First name', 'Ada'), text('email', 'Email', 'ada@example.test')]));
  time += 1000;
  kept.save('s1', JOB, read('https://jobs.example.test/apply/2', [text('why', 'Why us?', 'Because'), text('email', 'Email', 'ada.l@example.test')]));
  const form = kept.read('s1');
  assert.equal(form.start, 'https://jobs.example.test/apply/1?x=1#step');
  assert.deepEqual(form.addresses, ['https://jobs.example.test/apply/1', 'https://jobs.example.test/apply/2']);
  assert.deepEqual(form.answers.map(each => [each.field, each.answer.value]), [['first', 'Ada'], ['why', 'Because'], ['email', 'ada.l@example.test']]);
  assert.deepEqual(form.cookies, [{name: 'sid', value: 'fictional', domain: 'jobs.example.test', path: '/', secure: true, httpOnly: true}], 'a session cookie is kept, in the shape setCookies takes');
  assert.equal(form.since, 1000);
});

test('a reopened page is answered from what was kept, and only a new question is left for the AI', () => {
  const kept = createKeptForms(folder());
  kept.save('s1', JOB, read('https://jobs.example.test/apply/1', [text('first', 'First name', 'Ada')]));
  const asked = [{field: 'first', label: 'First name'}, {field: 'visa', label: 'Do you need a visa?'}];
  const answered = kept.answersFor('https://jobs.example.test/apply/1#jobpilotto-fill=s1', asked);
  assert.deepEqual(answered.answers.map(each => [each.field, each.value]), [['first', 'Ada']]);
  assert.deepEqual(answered.rest.map(each => each.field), ['visa']);
  assert.equal(kept.answersFor('https://elsewhere.example.test/apply/1', asked), null, 'another page gets nothing');
  assert.deepEqual(kept.keptAnswers('s1').answers.length, 1, 'by session');
  assert.equal(kept.keptAnswers(JOB).session, 's1', 'by the job\'s address ("Fill it again")');
});

test('a LinkedIn form keeps its answers but never its cookies', () => {
  const kept = createKeptForms(folder());
  kept.save('s1', 'https://www.linkedin.com/jobs/view/1', read('https://www.linkedin.com/jobs/view/1/apply', [text('phone', 'Phone', '+41 00 000 00 00')]));
  assert.deepEqual(kept.read('s1').cookies, []);
  assert.equal(kept.read('s1').answers.length, 1);
});

// Review of #4853: a page's cookies are a sign-in (form-window.js keeps them a day), so a kept form keeps them a day at most; its answers stay.
test('a kept form keeps its cookies sealed and a day at most, then they leave the file and the answers stay; with nothing to seal them none is kept', () => {
  let time = 0;
  const where = folder(), kept = createKeptForms(where, {now: () => time, ...lock});
  kept.save('s1', JOB, read('https://jobs.example.test/apply/1', [text('first', 'First name', 'Ada')]));
  assert.equal(kept.read('s1').cookies.length, 1, 'positive control: a fresh form keeps its sign-in');
  assert.equal(fs.readFileSync(path.join(where, 's1.json'), 'utf8').includes('fictional'), false, 'never in the clear on disk');
  const open = folder(), bare = createKeptForms(open);
  bare.save('s2', JOB, read('https://jobs.example.test/apply/1', [text('first', 'First name', 'Ada')]));
  assert.deepEqual(bare.read('s2').cookies, [], 'nothing to seal with: no cookie kept');
  assert.equal(fs.readFileSync(path.join(open, 's2.json'), 'utf8').includes('fictional'), false);
  time += 24 * 60 * 60 * 1000;
  assert.deepEqual(kept.read('s1').cookies, [], 'a day later it is not handed out');
  assert.equal(JSON.parse(fs.readFileSync(path.join(where, 's1.json'), 'utf8')).sealed, '', 'and reading it removed it from the disk, with no restart');
  assert.equal(kept.sweep(), 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(where, 's1.json'), 'utf8')).sealed, '', 'and the sweep removed it from the disk');
  assert.equal(kept.read('s1').answers.length, 1, 'the answers stay');
});

test('a form is dropped when its job ends, after the keeping days, and the file is the owner\'s only', () => {
  let time = 0;
  const where = folder(), kept = createKeptForms(where, {now: () => time});
  kept.save('s1', JOB, read('https://jobs.example.test/apply/1', [text('first', 'First name', 'Ada')]));
  kept.save('s2', JOB, read('https://jobs.example.test/apply/1', [text('first', 'First name', 'Ada')]));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(where, 's1.json')).mode & 0o777, 0o600);
  kept.forget('s1');
  assert.equal(kept.read('s1'), null);
  time += KEEP_DAYS * 24 * 60 * 60 * 1000;
  assert.equal(kept.read('s2'), null, 'too old to reopen');
  assert.equal(kept.sweep(), 1);
  assert.deepEqual(fs.readdirSync(where), []);
});

test('a session id that is not a plain name never becomes a path, and a storage with no folder keeps nothing', () => {
  const kept = createKeptForms(folder());
  assert.equal(kept.save('../../x', JOB, read(JOB, [])), null);
  assert.equal(keptFormsFor({}).save('s1', JOB, read(JOB, [text('a', 'A', 'b')])), null);
});
