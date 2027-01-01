// Journey: a job's form is open, its own CV then disappears from the computer: the form gets no file and a new Apply opens nothing; never the general CV (1 Jan 2027).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as apply from '../lib/apply.js';
import * as cv from '../lib/cv.js';
import {me} from '../lib/server-contact.js';
import {createStorage} from '../lib/storage.js';
import '../lib/tailored-files.js';   // as main.js does: it answers the check
import * as terminals from '../lib/terminals.js';

const URL_ = 'https://jobs.example.test/lost-cv';

test('scenario: the tailored CV disappears while its job waits: the open form gets no file, Apply again opens nothing', async () => {
  terminals._reset();
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-lost-cv-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite'});
  fs.mkdirSync(storage.path('cv/tailored'), {recursive: true});
  fs.writeFileSync(storage.path('cv.pdf'), '%PDF general');
  fs.writeFileSync(storage.path('cv/tailored/J9.json'), JSON.stringify({job: {code: 'J9', url: URL_, company: 'Contoso'}, cv: {}, inPlace: {pages: 1}}));
  fs.writeFileSync(cv.pdfPath(storage, 'J9'), '%PDF tailored');
  assert.equal(Buffer.from((await me(storage, URL_)).resume.data, 'base64').toString(), '%PDF tailored');

  fs.rmSync(cv.pdfPath(storage, 'J9'));
  const waiting = await me(storage, URL_);
  assert.deepEqual([waiting.resume, /Make it again/.test(waiting.filesStopped)], [null, true]);
  const opened = [];
  const again = await apply.applyOne(storage, URL_, {company: 'Contoso'}, {open: async () => { opened.push(1); }});
  assert.deepEqual([again.ok, opened, terminals.list()], [false, [], []]);
});
