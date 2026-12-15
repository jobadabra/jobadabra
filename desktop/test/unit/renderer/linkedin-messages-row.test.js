// LinkedIn messages' Connections row (renderer/linkedin-messages-words.js): the state line says the 3 h rhythm and the last good read, or why it is paused, never a message; the
// row is listed only while LinkedIn is signed in (pages/services-list.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {stateWords} from '../../../renderer/linkedin-messages-words.js';
const at = () => '13:40';

test('the state line: last good read, not read yet, or paused by a LinkedIn sign-in', () => {
  assert.equal(stateWords({last: {state: 'done', at: '2026-12-15T13:40:00Z'}}, at), 'Every 3 hours · last read 13:40');
  assert.equal(stateWords({last: null}, at), 'Every 3 hours · not read yet');
  assert.equal(stateWords({last: {state: 'signed-out', at: 'x'}}, at), 'Paused: LinkedIn asked you to sign in again');
  assert.equal(stateWords({last: {state: 'check', at: 'x'}}, at), 'Paused: LinkedIn asked you to sign in again');
});

test('the row is listed only while LinkedIn is signed in (its `needed` reads the row\'s own view)', async () => {
  const {readFileSync} = await import('node:fs');
  const source = readFileSync(new URL('../../../renderer/pages/services-list.js', import.meta.url), 'utf8');
  assert.match(source, /id: 'linkedin-messages'[^\n]*needed: \(\) => messagesView\.signedIn/);
});
