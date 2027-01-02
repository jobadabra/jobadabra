import test from 'node:test';
import assert from 'node:assert/strict';
import {recordingMeta} from '../../../renderer/pages/recording-meta.js';

const WORDS = {when: 'Nov 18, 03:25 AM', length: '3 min', state: 'Not transcribed', pillSays: 'Not transcribed', notion: 'Transcript in Notion', local: 'Stored on this Mac'};

test('one time, one state, and the place only when it is this computer alone', () => {
  assert.deepEqual(recordingMeta({title: 'Interview 17 Nov 20:25', inAccount: true}, WORDS), ['3 min']);
  assert.deepEqual(recordingMeta({title: 'Acme, round 1'}, {...WORDS, pillSays: 'Ready', state: 'Transcript ready'}), ['Nov 18, 03:25 AM', '3 min', 'Transcript ready', 'Stored on this Mac']);
});
