// Guard: data — a filled background form survives a restart on disk: its answers add up across steps, reopen the form with no AI, and a LinkedIn sign-in never lands in the file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as terminals from '../../../lib/terminals.js';
import {KEEP_DAYS, createKeptForms, keptFormsFor, settable} from '../../../lib/kept-forms.js';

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
  assert.deepEqual(form.pages, ['https://jobs.example.test/apply/1?x=1#step', 'https://jobs.example.test/apply/2']);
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

const form = 'https://jobs.example.test/apply';
const role = id => `${form}?job=${id}`;
const salary = [{field: 'salary', label: 'Expected pay'}];
const answerAt = (kept, url, job) => kept.answersFor(url, salary, job)?.answers[0]?.value ?? null;
const savePay = (kept, session, job, page, value) => kept.save(session, job, read(page, [{...text('salary', 'Expected pay', value), ...(value === '' ? {emptied: true} : {})}], []));   // '' = the person emptied it (live.mjs `emptied`)

test('query-distinct role answers survive either session-file order; an unseen role gets none', () => {
  for (const first of ['aaa', 'zzz']) {
    const dir = folder(), kept = createKeptForms(dir);
    savePay(kept, first, role(1), role(1), '111');
    savePay(kept, 'bbb', role(2), role(2), '222');
    const loaded = createKeptForms(dir);
    assert.deepEqual([1, 2, 3].map(id => answerAt(loaded, role(id), role(id))), ['111', '222', null], first);
    assert.equal(loaded.keptAnswers(role(2))?.session, 'bbb');
    assert.equal(loaded.keptAnswers(role(3)), null);
  }
});

test('an exact session disambiguates a shared form; an unmarked or wrong role page cannot borrow those answers', () => {
  const kept = createKeptForms(folder());
  savePay(kept, 'aaa', role(1), form, '111');
  savePay(kept, 'bbb', role(2), form, '222');
  assert.equal(answerAt(kept, form), null);
  assert.equal(answerAt(kept, `${form}#jobpilotto-fill=bbb`), '222');
  assert.equal(answerAt(kept, `${role(1)}#jobpilotto-fill=bbb`), null);
  assert.equal(answerAt(kept, `${role(1)}#jobpilotto-fill=missing`), null);
});

// #4905: job A's own posting is the form job B uses too.
test('a page with no session gives a job\'s answers only to a caller that names that job, for reading and for a verdict', () => {
  const kept = createKeptForms(folder());
  savePay(kept, 'aaa', form, form, '111');
  assert.deepEqual([answerAt(kept, form), answerAt(kept, form, role(2)), answerAt(kept, form, form)], [null, null, '111']);
  const verdict = [{key: kept.answersFor(form, salary, form).answers[0].recheck, answer: {field: 'salary', value: '999', use: 'fill'}}];
  assert.deepEqual([kept.markChecked(form, verdict), kept.markChecked(form, verdict, role(2))], [0, 0]);
  assert.equal(answerAt(kept, form, form), '111');
});

test('old records keep exact job and start evidence but their lossy page aliases are never used', () => {
  const dir = folder(), kept = createKeptForms(dir);
  savePay(kept, 'legacy', role(1), form, '111');
  const file = path.join(dir, 'legacy.json');
  const {pages: _pages, ...legacy} = JSON.parse(fs.readFileSync(file, 'utf8'));
  legacy.addresses.push(`${form}/later`);
  fs.writeFileSync(file, JSON.stringify(legacy));
  assert.equal(answerAt(kept, role(1), role(1)), '111');
  assert.equal(answerAt(kept, role(1)), null, 'no session and no job known: nothing');
  assert.equal(answerAt(kept, `${form}#jobpilotto-fill=legacy`), '111');
  assert.equal(answerAt(kept, `${form}/later#jobpilotto-fill=legacy`), null);
  savePay(kept, 'legacy', role(1), `${form}/later?job=1`, '111');
  assert.equal(answerAt(kept, `${form}/later?job=1#jobpilotto-fill=legacy`), '111');
  assert.equal(answerAt(kept, `${form}/later?job=2#jobpilotto-fill=legacy`), null);
});

test('a repeat role falls back to its newest session even if the older session saved later', () => {
  let now = 1000;
  const kept = createKeptForms(folder(), {now: () => now});
  savePay(kept, 'aaa', role(1), role(1), '111');
  now += 1000;
  savePay(kept, 'bbb', role(1), role(1), '222');
  now += 1000;
  savePay(kept, 'aaa', role(1), role(1), '333');
  assert.equal(answerAt(kept, role(1), role(1)), '222');
  assert.equal(kept.keptAnswers(role(1))?.session, 'bbb');
  assert.equal(answerAt(kept, `${role(1)}#jobpilotto-fill=aaa`), '333');
  now += 1000;
  savePay(kept, 'bbb', role(1), role(1), '');
  assert.equal(answerAt(kept, role(1), role(1)), null, 'an empty new session never falls back to an older answer');
});

test('a captured empty field clears its saved value while a field absent from this step is retained', () => {
  const dir = folder(), kept = createKeptForms(dir);
  kept.save('clear', role(1), read(role(1), [text('earlier', 'Earlier step', 'keep'), text('salary', 'Expected pay', '111')], []));
  savePay(kept, 'clear', role(1), role(1), '');
  const loaded = createKeptForms(dir);
  assert.deepEqual(loaded.read('clear').answers.map(row => [row.field, row.answer.value]), [['earlier', 'keep']]);
});

test('resetting a dropdown to an empty placeholder removes the old choice without storing the placeholder', () => {
  const kept = createKeptForms(folder()), page = role(1);
  const pick = (value, shown, picked) => ({id: 'select', type: 'select-one', label: 'Select one', value, shown, picked});
  kept.save('clear', page, read(page, [pick('one', 'One', true)], []));
  kept.save('clear', page, read(page, [{...pick('', 'Pick one', false), emptied: true}], []));
  assert.deepEqual(kept.read('clear').answers, []);
});

test('a LinkedIn form keeps its answers but never its cookies', () => {
  const kept = createKeptForms(folder());
  kept.save('s1', 'https://www.linkedin.com/jobs/view/1', read('https://www.linkedin.com/jobs/view/1/apply', [text('phone', 'Phone', '+41 00 000 00 00')]));
  assert.deepEqual(kept.read('s1').cookies, []);
  assert.equal(kept.read('s1').answers.length, 1);
});

// Review of #4853: a page's cookies are a sign-in, so a kept form keeps them a day at most; its answers stay.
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

// Coordinator 27, 20 Dec 2026: the owner keeps the answers up to 30 days, and the row (gone after 14) was the only way to them; what the person chose goes when the days are over, not before its form.
test('the row lives as long as its kept answers: there at day 15, gone at day 31, with the chosen file and the questions off the disk', () => {
  const start = Date.parse('2026-12-01T10:00:00Z'), where = folder(), cv = path.join(folder(), 'my-best-cv.pdf'), list = path.join(folder(), 'sessions.json');
  fs.writeFileSync(cv, 'cv');
  let time = start;
  const kept = createKeptForms(where, {now: () => time}), file = path.join(where, 'files', 's1');
  kept.files.add('s1', JOB, {slot: 'cv', label: 'CV'}, cv);
  kept.noteAsked('https://jobs.example.test/apply/1#jobpilotto-fill=s1', {asked: [{field: 'visa', label: 'Visa?', answer: {}}], facts: []}, JOB);
  time += 2 * 86400000;
  kept.save('s1', JOB, read('https://jobs.example.test/apply/1', [text('first', 'First name', 'Ada')]));
  fs.writeFileSync(list, JSON.stringify(['s1', 'bare'].map(id => ({id, url: JOB, status: 'done', startedAt: new Date(start).toISOString()}))));
  const rows = day => {
    time = start + day * 86400000; kept.sweep(); terminals._reset(); terminals.persist(list);
    terminals.restore(time, {find: () => '', keeps: id => kept.savedAt(id) !== null});
    const there = terminals.list().map(each => each.id); terminals._reset(); return there;
  };
  assert.deepEqual([rows(13).sort(), rows(15)], [['bare', 's1'], ['s1']], 'a row with nothing kept goes at 14 days, as before');
  assert.deepEqual([rows(31), fs.existsSync(file), fs.readdirSync(path.join(where, 'questions')).length], [['s1'], true, 1], 'saved on day 2: the file and the questions stay with the form');
  assert.deepEqual([rows(33), fs.existsSync(file), fs.readdirSync(path.join(where, 'questions')).length, fs.existsSync(path.join(where, 's1.json'))], [[], false, 0, false]);
});

test('a session id that is not a plain name never becomes a path, and a storage with no folder keeps nothing', () => {
  const kept = createKeptForms(folder());
  assert.equal(kept.save('../../x', JOB, read(JOB, [])), null);
  assert.equal(keptFormsFor({}).save('s1', JOB, read(JOB, [text('a', 'A', 'b')])), null);
});

// Why (20 Dec 2026): a declaration about the person (a public official) that an earlier fill wrote is judged once on reopen; what the person answered themselves never is.
test('a kept answer says who gave it and whether it was judged: ours is asked once, the person\'s own and a changed one never', () => {
  const kept = createKeptForms(folder()), page = 'https://jobs.example.test/apply/1', tagged = `${page}#jobpilotto-fill=s1`;
  const radio = (value, over) => ({id: '', name: 'official', type: 'radio', value: true, shown: value, label: 'Public official?', ...over});
  const asked = [{field: 'official', label: 'Public official?'}], first = () => kept.answersFor(tagged, asked).answers[0];
  kept.save('s1', JOB, read(page, [radio('No', {ours: true, declares: ''})], []));
  assert.deepEqual([!!first().recheck, first().mine, first().declares], [true, undefined, undefined]);
  kept.save('s1', JOB, read(page, [radio('No', {ours: true, declares: 'stated'})], []));
  assert.equal(first().declares, 'stated');
  kept.saveEdit('s1', {url: page, snapshot: {fields: [radio('Maybe', {ours: true, declares: ''})]}}, kept.savedAt('s1'));
  assert.deepEqual([first().value, first().mine, !!first().recheck], ['Maybe', undefined, true], 'changed by a fill of ours: still asked once (Claude review on #4991)');
  kept.saveEdit('s1', {url: page, snapshot: {fields: [radio('Yes', {ours: false, declares: ''})]}}, kept.savedAt('s1'));
  assert.deepEqual([first().value, first().mine, first().declares], ['Yes', true, undefined]);
  kept.save('s1', JOB, read(page, [radio('Yes', {ours: true, declares: ''})], []));
  assert.equal(first().mine, true, 'typed back by our fill, still the person\'s');
});

test('cookies keep only what Network.setCookies takes', () => {
  assert.deepEqual(settable([{name: 'n', value: 'v', domain: '.x.test', path: '/', secure: true, httpOnly: false, sameSite: 'Lax', expires: -1, size: 2, session: true, priority: 'Medium'}]),
    [{name: 'n', value: 'v', domain: '.x.test', path: '/', secure: true, httpOnly: false, sameSite: 'Lax'}]);
});
