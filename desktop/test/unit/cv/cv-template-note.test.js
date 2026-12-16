// A tailored CV that came from the template: the person is told once per CV file when the file itself can't be edited (lib/cv-template-note.js), a template CV whose
// cause is gone is tailored again by the batch (cv.js staleTemplate, job.retailor), and every fallback is counted by its code on the tailor flow's ok end (lib/flow-health.js notes).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as cvlib from '../../../lib/cv.js';
import {CANT_EDIT, CODES} from '../../../lib/cv-inplace-run.js';
import {templateNote} from '../../../lib/cv-template-note.js';
import {markFinished} from '../../../lib/job-flags.js';
import {tailorChosen} from '../../../lib/apply-tailor.js';
import {FLOWS} from '../../../lib/flow-health.js';
import {createStorage} from '../../../lib/storage.js';

const storageWithCv = (pdf = 'a CV file') => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-template-')), {encrypt: v => v, decrypt: v => v});
  fs.writeFileSync(storage.path('cv.pdf'), pdf);
  fs.mkdirSync(cvlib.dir(storage), {recursive: true});
  fs.writeFileSync(path.join(cvlib.dir(storage), 'cv.json'), JSON.stringify({name: 'Sam Example', jobs: []}));
  return storage;
};
const record = (extra = {}) => ({job: {code: 'abc123', url: 'https://jobs.example.com/1'}, createdAt: '2026-12-16T13:15:25.000Z', cv: {}, ...extra});

test('a CV file that can\'t be edited is said once, with one way out to the CV card; the app\'s own states are not said', () => {
  const storage = storageWithCv(), said = [];
  const notify = (...args) => said.push(args);
  for (const code of CODES.filter(code => !CANT_EDIT.includes(code))) assert.equal(templateNote(storage, code, notify), false, code);
  assert.equal(templateNote(storage, 'no-text', notify), true);
  assert.equal(templateNote(storage, 'few-bullets', notify), false, 'once per file');
  assert.equal(said.length, 1);
  const [title, body, target, tone] = said[0];
  assert.match(title, /standard design/);
  assert.match(body, /no selectable text/);
  assert.deepEqual([target, tone], [{card: 'cv'}, 'warn']);
  fs.writeFileSync(storage.path('cv.pdf'), 'another CV file');
  assert.equal(templateNote(storage, 'unreadable', notify), true, 'a new file is said again');
});

test('the batch\'s "Tailor each CV first" tailors again a template CV from before the fix (no record of the PDF, no inPlace), once its cause is gone', async () => {
  // The owner's 16 Dec CVs: cv.json read on 3 Oct (no import.json), tailored from the template with no code.
  const storage = storageWithCv();
  cvlib.save(storage, 'abc123', record(), Buffer.from('%PDF template'));
  const jobs = markFinished(storage, {jobs: [{code: 'abc123', url: 'https://jobs.example.com/1'}]}).jobs;
  assert.deepEqual([jobs[0].tailored, jobs[0].retailor], [true, true], 'its CV is still shown and sent, and marked to be tailored again');
  const tailored = [];
  await tailorChosen(jobs, async job => { tailored.push(job.code); return {ok: true}; });
  assert.deepEqual(tailored, ['abc123']);
});

test('a list checks cv.pdf once, however many template CVs it has', () => {
  const storage = storageWithCv();
  fs.writeFileSync(path.join(cvlib.dir(storage), 'import.json'), JSON.stringify({pdf: cvlib.pdfHash(storage)}));   // with its record, the check hashes cv.pdf
  for (const code of ['a1', 'b2', 'c3']) cvlib.save(storage, code, record({job: {code}}), Buffer.from('%PDF'));
  let reads = 0;
  const read = fs.readFileSync;
  fs.readFileSync = (file, ...rest) => { if (String(file).endsWith('cv.pdf')) reads += 1; return read(file, ...rest); };
  try { markFinished(storage, {jobs: ['a1', 'b2', 'c3'].map(code => ({code}))}); } finally { fs.readFileSync = read; }
  assert.equal(reads, 1);
});

test('the schedule does not send a template CV whose cause is gone; the Tailor offer and pill come back for it', async () => {
  const {finished} = await import('../../../lib/scheduled-apply.js');
  const {canTailor} = await import('../../../renderer/tailor-run.js');
  const job = {code: 'abc123', tailored: true, letter: true, status: 'saved'};
  assert.equal(finished(job), true);
  assert.equal(canTailor(job), false);
  assert.equal(finished({...job, retailor: true}), false);
  assert.equal(canTailor({...job, retailor: true}), true);
});

test('a template CV is kept when its file can\'t be edited, or when it was made before the in-place edit existed; an own-design CV always', () => {
  const storage = storageWithCv();
  for (const [extra, again] of [[{template: 'no-text'}, false], [{template: 'not-read'}, true], [{createdAt: '2026-10-20T10:00:00.000Z'}, false], [{inPlace: {pages: []}}, false]]) {
    cvlib.save(storage, 'abc123', record(extra), Buffer.from('%PDF'));
    assert.equal(cvlib.staleTemplate(storage, 'abc123'), again, JSON.stringify(extra));
  }
  storage.saveSettings({cvImport: {state: 'failed'}});   // the cause is not gone yet: tailoring again would fall back again
  cvlib.save(storage, 'abc123', record({template: 'not-read'}), Buffer.from('%PDF'));
  assert.equal(cvlib.staleTemplate(storage, 'abc123'), false);
});

test('every fallback code is a note of the tailor flow\'s ok end, so installs are counted (reason code only)', () => {
  assert.deepEqual(FLOWS.tailor.notes, CODES.map(code => `template-${code}`));
  for (const note of FLOWS.tailor.notes) assert.match(note, /^[a-z][a-z0-9_-]{0,39}$/, 'the site keeps a reason of this shape (jobadabra-web shared/flow-report.js ID)');
});
