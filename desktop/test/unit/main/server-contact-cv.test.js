import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pickCv, wordOf} from '../../../lib/server-contact.js';

const files = {'/t.pdf': Buffer.from('T'), '/g.pdf': Buffer.from('G')};
const read = path => { if (!files[path]) throw Object.assign(new Error('ENOENT'), {code: 'ENOENT'}); return files[path]; };

test('a missing tailored CV falls back to the general one, and says so', () => {
  const said = [];
  const say = (area, message, fields) => said.push([message, fields.error]);
  const cv = pickCv({tailored: {path: '/missing.pdf', name: 'CV_X_Coop.pdf'}, general: {path: '/g.pdf', name: 'CV.pdf'}, url: 'https://jobs.coop.ch/x', read, say});
  assert.equal(cv.name, 'CV.pdf');
  assert.equal(cv.tailored, false);
  assert.equal(Buffer.from(cv.data, 'base64').toString(), 'G');
  assert.deepEqual(said, [['CV: the tailored CV could not be read, using the general one', 'ENOENT']]);
});

test('the tailored CV wins when it is there; no CV at all is said, never silent', () => {
  const quiet = [];
  assert.equal(pickCv({tailored: {path: '/t.pdf', name: 'CV_X_Coop.pdf'}, general: {path: '/g.pdf', name: 'CV.pdf'}, read, say: (...a) => quiet.push(a)}).tailored, true);
  assert.equal(quiet.length, 0);
  const said = [];
  assert.equal(pickCv({tailored: null, general: {path: '/none.pdf', name: 'CV.pdf'}, read, say: (area, message) => said.push(message)}), null);
  assert.deepEqual(said, ['CV: the general CV could not be read']);
});

// Owner, 9 Oct 2026: twin test fills on employers outside the owner's list send no CV and no cover letter while "twin-no-files" is there.
test('files are withheld only in a twin, and only while its twin-no-files marker exists', async () => {
  const {withholdFiles} = await import('../../../lib/server-contact.js');
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-twin-files-'));
  const storage = {path: name => path.join(dir, name)};
  assert.equal(withholdFiles(storage, {JOBADABRA_TWIN: '1'}), false);   // no marker: files go as usual
  fs.writeFileSync(storage.path('twin-no-files'), '');
  assert.equal(withholdFiles(storage, {JOBADABRA_TWIN: '1'}), true);
  assert.equal(withholdFiles(storage, {}), false);                         // a real install never withholds
});

test('the Word document goes along only with the general CV drawn from it, never beside a tailored one', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const {pdfHash} = await import('../../../lib/cv.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-word-cv-')), storage = {path: name => path.join(dir, name)};
  fs.mkdirSync(storage.path('cv'), {recursive: true});
  fs.writeFileSync(storage.path('cv.pdf'), 'drawn');
  fs.writeFileSync(storage.path('cv/cv.docx'), 'the Word file');
  const resume = {name: 'CV_Ada.pdf', tailored: false};
  assert.deepEqual(wordOf(storage, resume), {}, 'a Word file the PDF was not drawn from is not this CV');
  fs.writeFileSync(storage.path('cv/docx.json'), JSON.stringify({pdf: pdfHash(storage)}));
  const {word} = wordOf(storage, resume);
  assert.deepEqual([word.name, Buffer.from(word.data, 'base64').toString()], ['CV_Ada.docx', 'the Word file']);
  assert.deepEqual([wordOf(storage, {...resume, tailored: true}), wordOf(storage, null)], [{}, {}]);
  assert.deepEqual(wordOf(storage, resume, () => { throw new Error('gone'); }), {});
});

// Codex on #5009: a Word import keeps its .docx name in the settings while cv.pdf is the PDF drawn from it, so every form got a PDF called .docx.
test('after a Word import the PDF goes out as .pdf and the Word document as .docx, and each is found again by the name a form shows', async () => {
  const cvlib = await import('../../../lib/cv.js'), fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-word-name-')), storage = {path: name => path.join(dir, name), settings: () => ({cvName: 'Ada v2.1.DOCX'})};
  fs.mkdirSync(storage.path('cv'), {recursive: true});
  fs.writeFileSync(storage.path('cv.pdf'), 'drawn');
  fs.writeFileSync(storage.path('cv/cv.docx'), 'the Word file');
  fs.writeFileSync(storage.path('cv/docx.json'), JSON.stringify({pdf: cvlib.pdfHash(storage)}));
  const resume = pickCv({tailored: null, general: {path: storage.path('cv.pdf'), name: storage.settings().cvName}});
  assert.deepEqual([resume.name, resume.type, wordOf(storage, resume).word.name], ['Ada v2.1.pdf', 'application/pdf', 'Ada v2.1.docx']);
  for (const [name, file] of [['Ada v2.1.pdf', 'cv.pdf'], ['Ada v2.1.docx', 'cv/cv.docx']]) assert.equal(cvlib.fileNamed(storage, '', name), storage.path(file), name);
  assert.equal(cvlib.fileNamed(storage, '', 'someone-else.pdf'), null, 'only the person\'s own CV');
  fs.writeFileSync(storage.path('cv.pdf'), 'another PDF picked later');
  assert.equal(cvlib.fileNamed(storage, '', 'Ada v2.1.docx'), null, 'a Word file this CV was not drawn from is not it');
  assert.deepEqual(['CV.pdf', 'CV', 'a.PDF', ''].map(cvlib.pdfNameOf), ['CV.pdf', 'CV.pdf', 'a.PDF', 'CV.pdf'], 'a PDF keeps its own name');
});
