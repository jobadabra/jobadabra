// A job's own CV and letter (lib/tailored-files.js): printed again only when that gives the same document, else its form is stopped, never sent the general ones. Invented person and job. Guard: safety — an employer must not get another CV than the one made for them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {setLocale} from '../../../i18n/index.js';
import {applyOne, openInChrome} from '../../../lib/apply.js';
import * as cv from '../../../lib/cv.js';
import {COMPUTER, sortOf} from '../../../lib/data-sorted.js';
import {jobCode} from '../../../lib/job-code.js';
import * as jobLetter from '../../../lib/job-letter.js';
import {me} from '../../../lib/server-contact.js';
import {createStorage} from '../../../lib/storage.js';
import {stopFor, tailoredProblem} from '../../../lib/tailored-files.js';

const URL_ = 'https://jobs.example.test/backend';
const BASE = {name: 'Ada Example', location: 'Zurich', summary: 'Engineer.', links: [], jobs: [{company: 'Acme', roles: [{title: 'SRE', period: '2024', place: 'Zurich', bullets: ['Ran the rota.'], skills: 'Go'}]}]};
const GENERAL = Buffer.from('%PDF general');

function home({template = 'no-reader', inPlace, pdf = false, letter = ''} = {}) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-tailored-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite'});
  fs.mkdirSync(storage.path('cv/tailored'), {recursive: true});
  fs.writeFileSync(storage.path('cv/cv.json'), JSON.stringify(BASE));
  fs.writeFileSync(storage.path('cv.pdf'), GENERAL);
  const record = {job: {code: 'J1', url: URL_, company: 'Contoso', title: 'Backend'}, cv: BASE, ...(template ? {template} : {}), ...(inPlace ? {inPlace} : {})};
  fs.writeFileSync(storage.path('cv/tailored/J1.json'), JSON.stringify(record));
  if (pdf) fs.writeFileSync(cv.pdfPath(storage, 'J1'), '%PDF tailored');
  if (letter) { fs.mkdirSync(jobLetter.dir(storage), {recursive: true}); fs.writeFileSync(path.join(jobLetter.dir(storage), 'J1.json'), JSON.stringify({text: letter})); }
  return storage;
}
const printer = (made = []) => async file => { made.push(path.basename(file)); return {pdf: Buffer.from('%PDF again'), overflow: []}; };
const denied = () => { throw Object.assign(new Error('EACCES'), {code: 'EACCES'}); };

test('a job that never had its own CV goes on with the general one', async () => {
  const storage = home();
  fs.rmSync(storage.path('cv/tailored/J1.json'));
  assert.equal(await stopFor(storage, URL_, {printPdf: printer()}), null);
  assert.equal(Buffer.from((await me(storage, URL_)).resume.data, 'base64').toString(), '%PDF general');
});

test('a missing PDF that the template drew is printed again and goes to the form', async () => {
  const storage = home(), made = [];
  assert.equal(await stopFor(storage, URL_, {printPdf: printer(made)}), null);
  assert.deepEqual([made, fs.readFileSync(cv.pdfPath(storage, 'J1'), 'utf8')], [['J1.html'], '%PDF again']);
  const details = await me(storage, URL_);
  assert.deepEqual([details.resume.tailored, details.filesStopped], [true, undefined]);
});

test('an edited copy of the person’s own file is never drawn again: the form gets nothing and is told why', async () => {
  const storage = home({template: '', inPlace: {pages: 1}});
  const problem = await stopFor(storage, URL_, {printPdf: printer(), platform: 'darwin'});
  assert.deepEqual([problem.what, problem.state, /on this Mac/.test(problem.error)], ['cv', 'gone', true]);
  assert.match((await stopFor(storage, URL_, {printPdf: printer(), platform: 'win32'})).error, /on this PC/);
  const details = await me(storage, URL_);
  assert.deepEqual([details.resume, details.coverLetterFile, details.coverLetterText, /Make it again/.test(details.filesStopped)], [null, null, '', true]);
});

test('a file that cannot be read for now is a try-again: nothing is printed, and no general CV', async () => {
  const storage = home({pdf: true}), made = [];
  const problem = await stopFor(storage, URL_, {printPdf: printer(made), read: denied});
  assert.deepEqual([problem.state, /Try again/.test(problem.error), made], ['unreadable', true, []]);
});

test('the same for the job’s own letter', async () => {
  const storage = home({pdf: true, letter: 'Dear Contoso, I ran the rota.'});
  assert.deepEqual([tailoredProblem(storage, URL_).what, tailoredProblem(storage, URL_).state], ['letter', 'gone']);
  assert.equal(await stopFor(storage, URL_, {printPdf: printer()}), null);
  assert.equal(jobLetter.hasPdf(storage, 'J1'), true);
});

test('a stopped job is not opened: not by its own button, not in a batch', async () => {
  const storage = home({template: '', inPlace: {pages: 1}}), opened = [];
  const one = await applyOne(storage, URL_, {}, {open: async () => { opened.push(1); }});
  assert.deepEqual([one.ok, /Make it again/.test(one.error)], [false, true]);
  const batch = await openInChrome(storage, [{url: URL_, title: 'Backend', company: 'Contoso'}], {open: async () => { opened.push(2); }});
  assert.deepEqual([batch.outcomes.map(o => o.status), opened], [['not-started'], []]);
});

test('a CV whose page needs the shared design or pictures is not printed again: they may not be the ones it was made with', async () => {
  for (const change of [record => { record.cv.layout = {pages: [{jobs: [0], banner: 'band.png'}]}; }, record => { record.cv.look = 'rich'; }, (record, storage) => fs.writeFileSync(storage.path('cv/style.css'), 'body{}')]) {
    const storage = home(), file = storage.path('cv/tailored/J1.json'), record = JSON.parse(fs.readFileSync(file, 'utf8'));
    change(record, storage);
    fs.writeFileSync(file, JSON.stringify(record));
    const made = [];
    assert.deepEqual([(await stopFor(storage, URL_, {printPdf: printer(made)})).state, made], ['gone', []]);
  }
});

test('a page with a picture is what stops the fixed-page design: the same record without it is printed', async () => {
  for (const [banner, state, printed] of [['band.png', 'gone', 0], [undefined, undefined, 1]]) {
    const storage = home(), file = storage.path('cv/tailored/J1.json'), record = JSON.parse(fs.readFileSync(file, 'utf8'));
    record.cv.layout = {pages: [{jobs: [0], banner}]};
    fs.writeFileSync(file, JSON.stringify(record));
    const made = [];
    assert.deepEqual([(await stopFor(storage, URL_, {printPdf: printer(made)}))?.state, made.length], [state, printed]);
    assert.equal(fs.readFileSync(storage.path('cv/tailored/J1.html'), 'utf8').includes('<img'), !!banner);
  }
});

test('a print that comes out empty is not the file: nothing is written, the form stays stopped', async () => {
  const storage = home();
  const problem = await stopFor(storage, URL_, {printPdf: async () => ({pdf: Buffer.alloc(0), overflow: []})});
  assert.deepEqual([problem.state, fs.existsSync(cv.pdfPath(storage, 'J1'))], ['gone', false]);
});

test('the app loads the answer: without it a form start would not be checked', () => {
  const main = fs.readFileSync(new URL('../../../main.js', import.meta.url), 'utf8');
  assert.match(main, /import \{setPrinter\} from '\.\/lib\/tailored-files\.js';/);
  assert.match(main, /setPrinter\(printPdf\)/);
});

test('the extension stops before it touches the page, with no file of its own either', async () => {
  const {fillKnownFields} = await import('../../../../extension/fill-tab-inputs.js');
  const touched = [], debug = {errors: []};
  const result = await fillKnownFields({tab: {id: 1}, config: {resume: {data: 'x', name: 'old.pdf'}}, answers: [], me: {filesStopped: 'Make it again.'}, debug, inPage: async () => { touched.push(1); }, useRemembered: () => { touched.push(2); }});
  assert.deepEqual([result.error, result.filled, touched, debug.errors], ['Make it again.', 0, [], ['Make it again.']]);
});

test('another job’s broken record does not stop this one', async () => {
  const storage = home(), made = [];
  fs.writeFileSync(storage.path(`cv/tailored/${jobCode('https://jobs.example.test/other')}.json`), '{"job":');
  assert.equal(await stopFor(storage, URL_, {printPdf: printer(made)}), null);
  assert.deepEqual(made, ['J1.html']);
});

test('this job’s own damaged record says to make it again, on the posting and on the form under it', async () => {
  const storage = home(), made = [];
  fs.rmSync(storage.path('cv/tailored/J1.json'));
  fs.writeFileSync(storage.path(`cv/tailored/${jobCode(URL_)}.json`), '{"job":');
  for (const url of [URL_, `${URL_}/application`, `${URL_}/apply/`]) {
    const problem = await stopFor(storage, url, {printPdf: printer(made)});
    assert.deepEqual([problem?.state, /Make it again/.test(problem?.error), made], ['gone', true, []], url);
  }
  assert.equal((await me(storage, URL_)).resume, null);
});

test('this job’s own record that cannot be read for now is a try-again', async () => {
  const storage = home();
  fs.rmSync(storage.path('cv/tailored/J1.json'));
  fs.mkdirSync(storage.path(`cv/tailored/${jobCode(URL_)}.json`));   // reading a folder fails without "not there"
  assert.equal((await stopFor(storage, URL_, {printPdf: printer()}))?.state, 'unreadable');
});

test('the sentence is in the app’s language, with the computer named for its system', async () => {
  const storage = home({template: '', inPlace: {pages: 1}});
  try {
    setLocale('de');
    assert.match((await stopFor(storage, URL_, {printPdf: printer(), platform: 'darwin'})).error, /nicht mehr auf diesem Mac/);
    assert.match((await stopFor(storage, URL_, {printPdf: printer(), platform: 'win32'})).error, /nicht mehr auf diesem PC/);
  } finally { setLocale('en'); }
});

test('a CV the move brought from Notion, its PDF alone: found for its job, never tailored again by itself, and its window opens', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-moved-')), storage = {path: (...parts) => path.join(dir, ...parts)};
  const url = 'https://jobs.example.com/roles/1', code = jobCode(url);
  cv.save(storage, code, {job: {code, url, company: 'Acme', title: 'SRE'}, fromNotion: true, changes: [], warnings: [], model: '', createdAt: '2027-01-02T10:00:00+00:00'}, Buffer.from('%PDF moved'));
  assert.equal(cv.forUrl(storage, url).job.code, code);
  assert.equal(cv.staleTemplate(storage, code, () => true), false);
  assert.match(fs.readFileSync(cv.reviewPage(storage, cv.load(storage, code)), 'utf8'), /Final CV: send this one/);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('a CV the move was cut off writing is a half-written file, which no move carries', () => {
  assert.equal(sortOf('cv/tailored/e4273c38.pdf.private-tmp'), COMPUTER);
  assert.match(fs.readFileSync(new URL('../../../../src/stores/move_own.py', import.meta.url), 'utf8'), /\{path\.name\}\.private-tmp/);
});
