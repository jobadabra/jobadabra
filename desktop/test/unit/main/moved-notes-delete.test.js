// The person deletes the notes a move kept: a copy first, then only the block goes (pages/moved-notes.js, IPC deleteMoveNotes).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import {saveCopy} from '../../../lib/profile-move.js';
import {registerTextOutlineHandlers} from '../../../lib/text-outline-handlers.js';

test('deleting the moved notes keeps every other line, and a copy with the notes is saved first', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-notes-')), {encrypt: value => value, decrypt: value => value});
  storage.saveSettings({store: 'sqlite'});
  storage.writeText('profile.md', '## Goals\n- No on-call\n\n## Notes from Notion\n### Old notes\n- a made-up remark\n');
  const handlers = {};
  registerTextOutlineHandlers({ipcMain: {handle: (name, fn) => { handlers[name] = (...args) => fn(null, ...args); }}, storage, DEMO: false, log: () => {},
    copy: storage => saveCopy(storage, {run: async () => ({file: ''})})});
  assert.deepEqual(await handlers.deleteMoveNotes(), {ok: true});
  const after = storage.readText('profile.md');
  assert.ok(after.includes('- No on-call'));
  assert.ok(!after.includes('made-up remark') && !after.includes('Notes from Notion'));
  const copies = path.join(storage.dir, 'before-your-details');
  assert.match(fs.readFileSync(path.join(copies, fs.readdirSync(copies)[0], 'profile.md'), 'utf8'), /made-up remark/);
});
