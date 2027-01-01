// Guard: data. What the account holds and this computer lacks comes down whole before the way back; what is here, or is not the person's, is never written (lib/store/bring-files.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {bringFiles, wholeFiles} from '../../../lib/store/bring-files.js';

function rig(there, here = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-bring-'));
  for (const [name, text] of Object.entries(here)) { fs.mkdirSync(path.dirname(path.join(dir, name)), {recursive: true}); fs.writeFileSync(path.join(dir, name), text); }
  const call = async (_storage, _entity, method, kwargs) => {
    if (method === 'refresh') return true;
    if (method === 'list') return Object.keys(there).map(name => ({name}));
    if (there[kwargs.name] === null) return false;
    fs.writeFileSync(kwargs.path, there[kwargs.name]); return true;
  };
  const files = () => fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(each => each.isFile()).map(each => path.relative(dir, path.join(each.parentPath, each.name)).replaceAll('\\', '/')).sort();
  return {storage: {dir}, call, files, read: name => fs.readFileSync(path.join(dir, name), 'utf8')};
}

test('a recorded call in pieces is put together in order, and one that is here stays as it is', async () => {
  const {storage, call, files, read} = rig({'recordings/a.webm.piece-002-of-002': 'two', 'recordings/a.webm.piece-001-of-002': 'one', 'recordings/b.webm': 'theirs', 'cv/base.pdf': 'cv'}, {'recordings/b.webm': 'mine'});
  assert.deepEqual(await bringFiles(storage, {call}), {brought: ['cv/base.pdf', 'recordings/a.webm'], failed: []});
  assert.deepEqual([read('recordings/a.webm'), read('recordings/b.webm'), files()], ['onetwo', 'mine', ['cv/base.pdf', 'recordings/a.webm', 'recordings/b.webm']]);
});

test('a missing piece or a file gone meanwhile fails by name and leaves no half file', async () => {
  const {storage, call, files} = rig({'recordings/a.webm.piece-001-of-002': 'one', 'recordings/c.webm': null});
  assert.deepEqual((await bringFiles(storage, {call})).failed.map(each => each.name), ['recordings/a.webm', 'recordings/c.webm']);
  assert.deepEqual(files(), []);
  assert.equal(wholeFiles(['x.piece-001-of-002']).get('x'), null);
});

test('a name outside the folder, a key file or one nobody sorted is never written', async () => {
  const {storage, call, files} = rig({'../outside.txt': 'x', 'recordings/../../outside.txt': 'x', 'secrets.json': '{}', 'settings.json/x': 'x', 'never-heard-of-it.txt': 'x'});
  assert.deepEqual(await bringFiles(storage, {call}), {brought: [], failed: []});
  assert.deepEqual([files(), fs.existsSync(path.join(storage.dir, '../outside.txt'))], [[], false]);
});
