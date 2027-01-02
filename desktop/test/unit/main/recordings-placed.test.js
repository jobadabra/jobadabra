import test from 'node:test';
import assert from 'node:assert/strict';
import {placed} from '../../../lib/interview-handlers.js';

test('a recording is in the account only when every piece of its own file is', async () => {
  const storage = {settings: () => ({store: 'server'})};
  const drafts = [{id: 'a', file: 'recording.webm'}, {id: 'b', file: 'recording.webm'}, {id: 'c', file: 'recording.webm'}];
  const held = ['interviews/a/recording.webm', 'interviews/b/recording.webm.piece-001-of-002', 'interviews/c/meta.json'].map(name => ({name}));
  assert.deepEqual((await placed(storage, drafts, async () => held)).map(draft => !!draft.inAccount), [true, false, false]);
  assert.deepEqual(await placed({settings: () => ({store: 'sqlite'})}, drafts, async () => held), drafts);
});
