// Guard: privacy — a code a site e-mailed and a robot check's own answer are never in a kept form: not written, not given back, and removed from a file an older version wrote.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {forgetCode, noteCodeAsked} from '../../../lib/code-step.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {withoutSecrets} from '../../../lib/kept-secrets.js';

const JOB = 'https://jobs.example.test/role-1', PAGE = 'https://jobs.example.test/apply/1';
const box = (id, label, value, more = {}) => ({id, name: id, type: 'text', label, value, ...more});
const read = fields => ({url: PAGE, storage: {cookies: [], origins: []}, snapshot: {fields, files: []}});
const answer = (field, label, value) => ({field, label, answer: {field, value, use: 'fill', mine: true}});
const letters = [...'Q7ZX4KPM'];
const FORM = [box('first', 'First name', 'Ada'), box('pay', 'Expected pay', '9')];
function place(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-secrets-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return {dir, file: id => path.join(dir, `${id}.json`), raw: id => fs.readFileSync(path.join(dir, `${id}.json`), 'utf8')};
}

test('a code in one box or in split boxes, and a check\'s answer, are never written, whatever the reader gave', t => {
  const at = place(t), kept = createKeptForms(at.dir);
  const shapes = {
    split: letters.map((letter, i) => box(`code-input-${i}`, i ? '' : 'Votre clé', letter)),
    numbered: letters.map((letter, i) => box(`s${i}`, `Sicherheitsschlüssel ${i + 1}`, letter)),
    half: letters.map((letter, i) => box(`code-input-${i}`, i ? '' : 'Votre clé', i ? '' : letter)),
    one: [box('otp', 'Verification code', 'SECRETCODE')],
    check: [box('g-recaptcha-response', '', 'SECRETCODE', {type: 'textarea'}), box('g-recaptcha-response-1', '', 'SECRETCODE', {type: 'textarea'})],
  };
  for (const [id, fields] of Object.entries(shapes)) {
    kept.save(id, JOB, read([...FORM, ...fields]), {byPerson: true});
    assert.deepEqual(kept.read(id).answers.map(each => each.field), ['first', 'pay'], id);
    assert.doesNotMatch(at.raw(id), /SECRETCODE|"value":"[QZXKPM]"/, id);
    assert.equal(kept.notTheirs(id), '', `${id}: what is not kept never holds a send`);
  }
});

// Claude review on #5364: blank boxes numbered alike hold no code, and what the person emptied there stays theirs.
test('a row of numbered questions the person emptied is kept as it was', () => {
  const skills = [1, 2, 3, 4].map(n => ({field: `skill${n}`, label: `Skill ${n}`}));
  const form = {answers: [{field: 'first', label: 'First name', answer: {value: 'Ada'}}], cleared: skills, blanks: skills.map(each => `${each.field}\n${each.label}`)};
  assert.equal(withoutSecrets(form), form);
});

test('a code an older version kept is never given back, and the next start removes it from the file', t => {
  const at = place(t), now = 1000;
  const old = {version: 1, session: 's1', jobUrl: JOB, start: PAGE, since: 1, at: now, addresses: [PAGE], pages: [PAGE], cleared: [{field: 'code-input-3', label: ''}], proven: [], emptied: [], boxes: [], sealed: '',
    answers: [answer('g-recaptcha-response', '', 'SECRETCODE'), answer('code-input-0', 'Votre clé', 'Q'), answer('first', 'First name', 'Ada')], blanks: letters.slice(1).map((_, i) => `code-input-${i + 1}\n`)};
  fs.writeFileSync(at.file('s1'), JSON.stringify(old));
  const kept = createKeptForms(at.dir, {now: () => now});
  assert.deepEqual(kept.keptAnswers('s1').answers.map(each => each.field), ['first']);
  assert.deepEqual(kept.theirsFor(JOB).values.map(each => each.field ?? each.key), ['first']);
  kept.sweep();
  assert.doesNotMatch(at.raw('s1'), /SECRETCODE|"value":"Q"/);
  const after = JSON.parse(at.raw('s1'));
  assert.deepEqual([after.at, after.start, after.answers.length, after.cleared.length], [now, PAGE, 1, 0], 'the rest of the form stays as it was');
});

test('short answers of the form\'s own questions are kept: each has its own words', t => {
  const kept = createKeptForms(place(t).dir);
  const years = ['Java', 'Go', 'Rust', 'SQL', 'Bash'].map((skill, i) => box(`q-${i}`, `Years of ${skill}`, String(i + 1)));
  kept.save('s1', JOB, read([...years, box('country', 'Country code', '41')]));
  assert.equal(kept.read('s1').answers.length, 6);
});

test('a page the judge read as asking for a code is not read into the kept form, whatever its words or boxes', async t => {
  const at = place(t), kept = createKeptForms(at.dir), item = {id: 's1', url: JOB, background: {state: 'manual_submit_required', reason: 'captcha_runtime'}};
  let page = read(FORM), reads = 0;
  const look = async () => { reads += 1; return page; };
  const keeper = createFormKeeper({kept, page: async () => 'ws://held', read: look, readEdit: look, send: async () => {}, editMs: 0});
  await keeper.snap(item, {byPerson: true});
  await noteCodeAsked('s1', {codeAsked: true}, async () => false);
  t.after(() => forgetCode('s1'));
  page = read([box('k', 'Введите ключ', 'SECRETCODE')]);
  reads = 0;
  await keeper.snap(item, {byPerson: true});
  await keeper.keepEdit('s1', () => item);
  await keeper.snapAll([item]);
  assert.equal(reads, 0);
  assert.deepEqual(kept.read('s1').answers.map(each => each.field), ['first', 'pay']);
});
