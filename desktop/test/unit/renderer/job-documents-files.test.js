// The Documents tab's Tailored CV row shows and saves only a CV. A job can hold a cover letter and no CV (found 2 Jan 2027: the row showed
// "Letter_….pdf" and "Save as…" would have saved the letter under "Tailored CV"). The real tab on tiny-dom, made-up names only.
import '../../../i18n/screens-helpers.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {jobCvName} from '../../../lib/cv-job-name.js';

install();
const {documentsTab} = await import('../../../renderer/job-drawer/tab-documents.js');

const doc = name => ({name, type: 'application/pdf', url: `data:application/pdf;name=${name}`});
const LETTER = doc('Letter_Sam_Example_Acme.pdf');

async function tab(documents, code = 'J1') {
  const saved = [];
  globalThis.window.pilot = {
    cvOf: async () => ({tailored: true}), jobLetter: async () => null, openTailoredCv: () => {},
    jobFileSave: async (name, url) => { saved.push([name, url]); return {ok: true}; },
    tailoredCvSave: async code => { saved.push(code); return {ok: true}; },
  };
  const job = {code, title: 'SRE', company: 'Acme', url: 'https://example.test/1', tailored: true};
  const [cv, , ...rest] = documentsTab({job, parts: {documents}}, () => {});
  const save = node => node?.querySelectorAll('button').find(button => button.textContent.trim().startsWith('Save'));
  return {cv, rest, saved, save};
}

test('a job that holds only a letter: the CV row names no file, and "Save as…" saves the CV on this computer, the one "Open" shows; the letter stays in the job\'s own list', async () => {
  const t = await tab([LETTER]);
  assert.doesNotMatch(t.cv.textContent, /Letter_/);
  t.save(t.cv).click();
  assert.deepEqual(t.saved, ['J1'], 'by the job\'s code, never the letter\'s bytes');
  assert.equal(t.rest.length, 1);
  assert.match(t.rest[0].textContent, /Letter_Sam_Example_Acme\.pdf/);
});

test('with a letter first, the CV row shows and saves the CV, and the other files are listed apart', async () => {
  for (const name of [jobCvName({company: 'Acme', title: 'SRE'}), 'CV_Sam_Example_Acme.pdf']) {
    const t = await tab([LETTER, doc(name)]);
    assert.ok(t.cv.textContent.includes(name), name);
    assert.doesNotMatch(t.cv.textContent, /Letter_/);
    t.save(t.cv).click();
    assert.deepEqual(t.saved, ['J1']);
    assert.doesNotMatch(t.rest[0].textContent, /CV[ _]/);
  }
});

test('a job with no code saves the CV file it holds', async () => {
  const name = 'CV_Sam_Example_Acme.pdf', t = await tab([LETTER, doc(name)], '');
  t.save(t.cv).click();
  assert.deepEqual(t.saved, [[name, doc(name).url]]);
});

test('a job that holds only its CV has no second list', async () => {
  const t = await tab([doc('CV_Sam_Example_Acme.pdf')]);
  assert.equal(t.rest.length, 0);
});
