// Guard: data — what the fit score is told about the person (lib/about-you.js scoreEvidence, read by src/ai/score_evidence.py): the CV as an employer reads it, and apart from it what
// only the Experience holds. Mixed up, a fact missing from the CV would count as stated and the score would hide it (owner, 12 Dec 2026). Fictional person; no AI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {scoreEvidence, writeBundle} from '../../../lib/about-you.js';
import {pdfPath, save} from '../../../lib/cv.js';
import {addBullet, addCorrection, addSkill} from '../../../lib/experience-added.js';
import {mainKey} from '../../../lib/experience.js';
import {createStorage} from '../../../lib/storage.js';

const CV = {name: 'Ada Example', email: 'ada@example.test', summary: 'SRE.', skills: 'Kubernetes', jobs: [{company: 'Acme', roles: [{title: 'SRE', period: '2024', bullets: ['Ran incidents.']}]}]};
const person = cv => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-score-evidence-')), {encrypt: v => v, decrypt: v => v});
  fs.mkdirSync(storage.path('cv'), {recursive: true});
  if (cv) fs.writeFileSync(path.join(storage.path('cv'), 'cv.json'), JSON.stringify(cv));
  return storage;
};

test('the CV and what only the Experience holds go apart; the person\'s contact is not sent', () => {
  const storage = person(CV);
  assert.equal(scoreEvidence(storage).more, null, 'nothing beyond the CV');
  addBullet(storage, CV, mainKey(CV), {mainJob: 0, mainRole: 0, text: 'Led the Kafka migration.'});
  addSkill(storage, 'Argo CD');
  addCorrection(storage, 'Speaks Dutch.');
  const {cv, more} = scoreEvidence(storage);
  assert.deepEqual(cv.jobs[0].roles[0].bullets, ['Ran incidents.']);
  assert.equal(cv.skills, 'Kubernetes');
  assert.deepEqual(more, {roles: [{company: 'Acme', title: 'SRE', bullets: ['Led the Kafka migration.']}], skills: 'Argo CD', corrections: ['Speaks Dutch.']});
  assert.doesNotMatch(JSON.stringify(cv), /ada@example/);
});

test('a tailored CV goes beside the main one, under its job\'s address; one without its PDF does not', () => {
  const storage = person(CV);
  assert.deepEqual(scoreEvidence(storage).tailored, {});
  const record = (code, url) => ({job: {code, url}, cv: {...CV, skills: 'Kubernetes, Argo CD'}});
  save(storage, 'j1', record('j1', 'https://jobs.example/1'), Buffer.from('%PDF'));
  save(storage, 'j2', record('j2', 'https://jobs.example/2'), Buffer.from('%PDF'));
  fs.unlinkSync(pdfPath(storage, 'j2'));
  const {cv, tailored} = scoreEvidence(storage);
  assert.equal(cv.skills, 'Kubernetes');
  assert.deepEqual(Object.keys(tailored), ['https://jobs.example/1']);
  assert.match(tailored['https://jobs.example/1'].skills, /Argo CD/);
  assert.doesNotMatch(JSON.stringify(tailored), /ada@example/);
});

test('the run\'s file carries it beside the kit\'s part; without a CV the score part is null', () => {
  for (const [cv, want] of [[CV, 'SRE.'], [null, undefined]]) {
    const storage = person(cv), file = writeBundle(storage, 'kit', storage.path('about.json'));
    const said = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(said.score?.cv.summary, want);
    assert.equal(said.reader, 'kit');
  }
});
