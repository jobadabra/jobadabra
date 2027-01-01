// Guard: data. The copy offered before an interview is deleted holds its audio and words, never overwrites, and is read back before anything is deleted (lib/interview-copy.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {copyInfo, folderName, saveCopy} from '../../../lib/interview-copy.js';

const ID = 'abcd1234-1111', OTHER = 'abcd1234-2222';
function setup({store = 'sqlite', local = true, held = {}, record = {}} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-copy-')), place = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-place-'));
  const storage = {dir, path: each => path.join(dir, each), settings: () => ({store})};
  fs.mkdirSync(path.join(dir, 'recordings'));
  if (local) fs.writeFileSync(path.join(dir, 'recordings', 'Call [abcd12341111].webm'), 'the audio');
  const call = async (_, entity, method, args = {}) => {
    if (entity === 'interviews' && method === 'get') return {id: ID, title: 'Acme: SRE / round 1', at: '2027-01-02T10:00:00Z', input: 'Recording', round: 'Screen', transcript: 'said things', review: 'went well', ...record};
    if (entity === 'interviews') return [{id: ID}, {id: OTHER}];
    if (method === 'list') return Object.keys(held).map(name => ({name}));
    if (method === 'get') { fs.mkdirSync(path.dirname(args.path), {recursive: true}); fs.writeFileSync(args.path, held[args.name]); return true; }
    return null;
  };
  return {dir, place, storage, call};
}
const read = (folder, name) => fs.readFileSync(path.join(folder, name), 'utf8');

test('a title with / and : makes a safe folder name, with the date', () => {
  assert.equal(folderName('Acme: SRE / round 1', '2027-01-02T10:00:00Z'), 'Acme SRE round 1 2027-01-02');
  assert.equal(folderName('..', ''), 'Interview');
});

test('the copy holds the audio, the words and what the interview was, and a second one takes a new folder', async () => {
  const one = setup();
  const first = await saveCopy(one.storage, {pageId: ID, job: 'Acme · SRE'}, one.place, {call: one.call});
  assert.equal(read(first, 'Call [abcd12341111].webm'), 'the audio');
  assert.equal(read(first, 'transcript.txt'), 'said things');
  assert.equal(read(first, 'review-and-notes.md'), 'went well');
  assert.match(read(first, 'interview.txt'), /Acme: SRE \/ round 1[\s\S]*2027-01-02[\s\S]*Screen[\s\S]*Acme · SRE/);
  const second = await saveCopy(one.storage, {pageId: ID}, one.place, {call: one.call});
  assert.notEqual(first, second);
  assert.equal(read(first, 'transcript.txt'), 'said things');
});

test('a copy that cannot be written throws and leaves no half folder', async () => {
  const one = setup();
  fs.mkdirSync(path.join(one.dir, 'recordings', 'Broken [abcd12341111].webm'));
  await assert.rejects(saveCopy(one.storage, {pageId: ID}, one.place, {call: one.call}));
  assert.deepEqual(fs.readdirSync(one.place), []);
});

test('an interview that cannot be read is no copy', async () => {
  const one = setup();
  await assert.rejects(saveCopy(one.storage, {pageId: ID}, one.place, {call: async () => null}));
  assert.deepEqual(fs.readdirSync(one.place), []);
});

test('audio that is only on our servers is fetched first, pieces joined; another interview\'s is left', async () => {
  const one = setup({store: 'server', local: false, held: {'recordings/Call [abcd12341111].webm.piece-001-of-002': 'the ', 'recordings/Call [abcd12341111].webm.piece-002-of-002': 'audio', 'recordings/Else [abcd12342222].webm': 'no'}});
  assert.deepEqual(await copyInfo(one.storage, {pageId: ID}, {call: one.call}), {missing: false, accountToo: true});
  assert.deepEqual(fs.readdirSync(path.join(one.dir, 'recordings')), ['Call [abcd12341111].webm']);
  assert.equal(read(path.join(one.dir, 'recordings'), 'Call [abcd12341111].webm'), 'the audio');
});

test('audio that is nowhere is said before the person chooses', async () => {
  const one = setup({local: false});
  assert.deepEqual(await copyInfo(one.storage, {pageId: ID}, {call: one.call}), {missing: true, accountToo: false});
});
