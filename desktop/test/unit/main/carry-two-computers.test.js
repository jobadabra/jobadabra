// The same file touched on two computers: nothing of either is lost, and what the account holds reaches the computer that lacks it.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {carry} from '../../../lib/store/carry.js';

const sha = text => crypto.createHash('sha256').update(text).digest('hex');

// One computer that last carried `was`, and an account that now holds `there` under `name`.
function setup(name, {was, here, there}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-two-')), cache = path.join(dir, 'data', 'account', 'a');
  const storage = {dir, path: each => path.join(dir, each), secret: () => '', settings: () => ({}), saveSettings() {}, readText: () => '', writeText() {}};
  if (here !== undefined) fs.writeFileSync(path.join(dir, name), here);
  fs.mkdirSync(cache, {recursive: true});
  fs.writeFileSync(path.join(cache, 'carried.json'), JSON.stringify({files: {[name]: sha(was)}}));
  const account = new Map([[name, Buffer.from(there)]]);
  const call = async (_, entity, method, args = {}) => {
    if (method === 'refresh') return true;
    if (entity !== 'files') return null;
    if (method === 'held') return [...account].map(([each, body]) => ({name: each, sha256: sha(body)}));
    if (method === 'get') { fs.writeFileSync(args.path, account.get(args.name)); return true; }
    if (method === 'put') account.set(args.name, fs.readFileSync(args.path).subarray(args.from, args.from + args.size));
    if (method === 'delete') account.delete(args.name);
    return true;
  };
  const everywhere = () => [...account.values(), ...fs.readdirSync(dir, {recursive: true}).map(each => path.join(dir, each)).filter(each => fs.statSync(each).isFile()).map(each => fs.readFileSync(each))].map(String);
  return {dir, cache, account, run: () => carry(storage, {call, cache, boards: async () => undefined, agreed: () => true}), everywhere};
}

test('answers asked on both computers since the last look: neither computer\'s are lost', async () => {
  const one = setup('asks.jsonl', {was: 'first\n', here: 'first\nasked here\n', there: 'first\nasked there\n'});
  await one.run();
  assert.equal(one.everywhere().some(text => text.includes('asked there')), true);
  assert.equal(one.everywhere().some(text => text.includes('asked here')), true);
});

test('deleted here, replaced on the other computer: the new CV comes down', async () => {
  const one = setup('cv.pdf', {was: 'old CV', there: 'new CV'});
  await one.run();
  assert.equal(fs.existsSync(path.join(one.dir, 'cv.pdf')), true);
});

test('both added to a list kept as one file: both computers\' entries stay, and no copy is needed', async () => {
  const one = setup('sessions.json', {was: '[]', here: '[{"id":"a","n":1}]', there: '[{"id":"b","n":2}]'});
  await one.run();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(one.dir, 'sessions.json'), 'utf8')).map(each => each.id).sort(), ['a', 'b']);
  assert.deepEqual(fs.readdirSync(one.dir).filter(each => each.endsWith('.before-account')), []);
});

test('both changed one answer: one is used and the other is kept beside it', async () => {
  const one = setup('option-picks.json', {was: '{}', here: '{"country":"mine"}', there: '{"country":"theirs"}'});
  await one.run();
  assert.ok(one.everywhere().some(text => text.includes('mine')) && one.everywhere().some(text => text.includes('theirs')));
});

// Deleted means deleted (owner): an entry or a file removed on one computer does not come back from another.
for (const [name, start, kept, theirs, mine] of [
  ['learned-words.json', '{"gone":"1","stays":"2"}', {stays: '2', theirs: '3', mine: '4'}, '{"stays":"2","theirs":"3"}', '{"gone":"1","stays":"2","mine":"4"}'],
  ['sessions.json', '[{"id":"gone"},{"id":"stays"}]', ['mine', 'stays', 'theirs'], '[{"id":"stays"},{"id":"theirs"}]', '[{"id":"gone","n":1},{"id":"stays"},{"id":"mine"}]'],
  ['asks.jsonl', 'gone\nstays\n', ['mine', 'stays', 'theirs'], 'stays\ntheirs\n', 'gone\nstays\nmine\n'],
]) test(`${name}: an entry removed on the other computer stays removed when both changed the list`, async () => {
  const one = setup(name, {was: start, here: start, there: start});
  await one.run();   // both hold the same: what was carried is noted
  fs.writeFileSync(path.join(one.dir, name), mine);
  one.account.set(name, Buffer.from(theirs));
  await one.run();
  const text = fs.readFileSync(path.join(one.dir, name), 'utf8');
  const got = name.endsWith('.jsonl') ? text.split('\n').filter(Boolean).sort() : Array.isArray(kept) ? JSON.parse(text).map(each => each.id).sort() : JSON.parse(text);
  assert.deepEqual(got, kept);
  assert.equal(one.account.get(name).toString(), text);
  assert.ok(!fs.readFileSync(path.join(one.cache, 'carried.json'), 'utf8').includes('gone'), 'the book keeps no removed entry, only hashes');
});

test('a computer that was signed out does not send a file the account deleted meanwhile', async () => {
  const one = setup('cv.pdf', {was: 'letter', here: 'letter', there: 'letter'});
  await one.run();
  one.account.delete('cv.pdf');   // deleted elsewhere while this one was out, so it holds no record of the deletion
  await one.run();
  assert.equal(one.account.has('cv.pdf'), false);
});
