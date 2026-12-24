// Which file the CV's name in the drawer opens (lib/form-file-handlers.js): the one that went in, never one changed after the Send.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {filesOf, registerFormFile} from '../../../lib/form-file-handlers.js';

const at = 1_800_000_000_000;
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-form-file-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const storage = {dir, path: name => path.join(dir, name), settings: () => ({cvName: 'Ada_CV.docx'})};
  fs.writeFileSync(storage.path('cv.pdf'), '%PDF-');
  fs.utimesSync(storage.path('cv.pdf'), at / 1000, at / 1000);
  return storage;
}
const NONE = {kept: () => [], tailored: () => null};

test('the general CV by the name it goes out under, until it changes after the Send', t => {
  const storage = setup(t), names = background => filesOf(storage, {url: 'https://jobs.example.test/1', background}, NONE).map(each => each.name);
  assert.deepEqual(names({}), ['Ada_CV.pdf']);
  assert.deepEqual(names({submittedAt: at + 1000}), ['Ada_CV.pdf']);
  assert.deepEqual(names({submittedAt: at - 1000}), [], 'changed since: not the file the site got');
});

test('a file chosen by hand comes first, opened as a copy under its own name; an unknown name opens nothing', async t => {
  const storage = setup(t), handlers = {}, opened = [];
  const own = filesOf(storage, {url: 'https://jobs.example.test/1'}, {...NONE, kept: () => [{name: 'Ada_CV.pdf', data: 'QQ=='}, {name: '', data: '', cleared: true}]});
  assert.deepEqual(own.map(each => [each.name, !!each.own]), [['Ada_CV.pdf', true], ['Ada_CV.pdf', false]]);
  registerFormFile({ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, storage, shell: {openPath: async file => { opened.push(file); return ''; }}, item: () => ({url: '', background: {}})});
  assert.deepEqual([await handlers.formFiles(null, 's'), await handlers.formFileOpen(null, 's', '../../etc/passwd'), await handlers.formFileOpen(null, 's', 'Ada_CV.pdf')], [['Ada_CV.pdf'], {ok: false}, {ok: true}]);
  assert.deepEqual(opened, [storage.path('cv.pdf')]);
});
