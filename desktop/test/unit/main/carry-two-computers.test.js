// The same file touched on two computers: nothing of either is lost, and what the account holds reaches the computer that lacks it.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {carry, changedHere} from '../../../lib/store/carry.js';
import {forget, noteRemoval, removals} from '../../../lib/store/forgotten.js';

const sha = text => crypto.createHash('sha256').update(text).digest('hex');

// One computer that last carried `was`, and an account that now holds `there` under `name`.
function setup(name, {was, here, there}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-two-')), cache = path.join(dir, 'data', 'account', 'a');
  const storage = {dir, path: each => path.join(dir, each), secret: () => '', settings: () => ({}), saveSettings() {}, readText: () => '', writeText() {}};
  if (here !== undefined) { fs.mkdirSync(path.dirname(path.join(dir, name)), {recursive: true}); fs.writeFileSync(path.join(dir, name), here); }
  fs.mkdirSync(cache, {recursive: true});
  fs.writeFileSync(path.join(cache, 'carried.json'), JSON.stringify({files: {[name]: sha(was)}}));
  const account = new Map([[name, Buffer.from(there)]]), gone = [], interviews = [], state = {store: 'first', filled: null};
  const call = async (_, entity, method, args = {}) => {
    if (method === 'refresh') return true;
    if (method === 'store') return state.store;
    if (entity === 'interviews') return interviews;
    if (entity === 'settings' && method === 'get' && args.id === 'fill_switches') return state.filled;
    if (entity !== 'files') return null;
    if (method === 'held') return [...account].map(([each, body]) => ({name: each, sha256: sha(body)}));
    if (method === 'get') { fs.mkdirSync(path.dirname(args.path), {recursive: true}); fs.writeFileSync(args.path, account.get(args.name)); return true; }
    if (method === 'put') account.set(args.name, fs.readFileSync(args.path).subarray(args.from, args.from + args.size));
    if (method === 'gone') return gone.filter(each => args.names.includes(each));
    if (method === 'delete') account.delete(args.name);
    return true;
  };
  const everywhere = () => [...account.values(), ...fs.readdirSync(dir, {recursive: true}).map(each => path.join(dir, each)).filter(each => fs.statSync(each).isFile()).map(each => fs.readFileSync(each))].map(String);
  return {dir, cache, account, gone, interviews, state, storage, run: () => carry(storage, {call, cache, boards: async () => undefined, agreed: () => true}), everywhere};
}

test('answers asked on both computers since the last look: neither computer\'s are lost', async () => {
  const one = setup('asks.jsonl', {was: 'first\n', here: 'first\nasked here\n', there: 'first\nasked there\n'});
  await one.run();
  assert.equal(one.everywhere().some(text => text.includes('asked there')), true);
  assert.equal(one.everywhere().some(text => text.includes('asked here')), true);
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

// Deletion against a change (owner's rule): nothing tells an edit by the person after the deletion from one the app made, so the deletion wins.
const aside = (one, name) => fs.readFileSync(path.join(one.dir, 'account-removed', name), 'utf8');
for (const [what, name] of [['a recording', 'recordings/call [abc].webm'], ['a transcript', 'interviews/one/transcript.md'], ['a portrait', 'portrait.md'], ['a CV', 'cv.pdf']]) {
  test(`${what} deleted on another computer and changed here is taken away, not sent`, async () => {
    const one = setup(name, {was: 'old', here: 'changed here', there: 'old'});
    one.account.delete(name); one.gone.push(name);
    await one.run();
    assert.equal(one.account.has(name), false);
    assert.equal(fs.existsSync(path.join(one.dir, name)), false);
    if (!/^(recordings|interviews)\//.test(name)) assert.equal(aside(one, name), 'changed here');   // only a call, its words and notes go for good
    else assert.equal(one.everywhere().includes('changed here'), false, 'really deleted');
  });

  test(`${what} changed since, with no record of the deletion here (signed out meanwhile), stays here and is not sent`, async () => {
    const one = setup(name, {was: 'old', here: 'changed here', there: 'old'});
    one.account.delete(name);
    await one.run(); await one.run();
    assert.equal(one.account.has(name), false);
    assert.equal(fs.readFileSync(path.join(one.dir, name), 'utf8'), 'changed here');
    assert.equal(changedHere(one.storage, one.cache), false, 'and it is not carried every minute');
    one.account.set(name, Buffer.from('a new one'));
    await one.run();
    assert.ok(one.everywhere().includes('changed here'), 'a later file from the account does not overwrite it without a copy');
  });
}

test('a file only written again (a new time stamp) is no change: the deletion sets it aside', async () => {
  const one = setup('cv.pdf', {was: 'same', here: 'same', there: 'same'});
  fs.utimesSync(path.join(one.dir, 'cv.pdf'), new Date(0), new Date(0));
  one.account.delete('cv.pdf'); one.gone.push('cv.pdf');
  await one.run();
  assert.equal(one.account.has('cv.pdf'), false);
});

test('a CV gone from this disk is nobody\'s deletion: it comes back, the newer one when the other computer replaced it', async () => {
  for (const there of ['old CV', 'new CV']) {
    const one = setup('cv.pdf', {was: 'old CV', there});
    await one.run();
    assert.equal(one.account.get('cv.pdf').toString(), there);
    assert.equal(fs.readFileSync(path.join(one.dir, 'cv.pdf'), 'utf8'), there);
  }
});

test('the app\'s own removal takes the account\'s copy, unless the other computer changed it since', async () => {
  for (const [there, left] of [['old letter', false], ['new letter', true]]) {
    const one = setup('cover-letter/letter.pdf', {was: 'old letter', there});
    noteRemoval(one.storage, 'cover-letter/letter.pdf');
    await one.run();
    assert.equal(one.account.has('cover-letter/letter.pdf'), left, there);
    assert.equal(fs.existsSync(path.join(one.dir, 'cover-letter/letter.pdf')), left, there);
    assert.deepEqual(removals(one.storage), [], 'the note is used once');
  }
});

test('a recording tag that another interview\'s id starts with is set aside, never deleted', async () => {
  for (const [others, deleted] of [[[{id: 'abcd1234-9999'}], false], [[{id: 'ffff0000-1111'}], true]]) {
    const name = 'recordings/Call 11112222 [abcd1234].webm', one = setup(name, {was: 'made up sound', here: 'made up sound', there: 'made up sound'});
    one.interviews.push(...others);
    forget(one.storage, 'recordings/*[abcd1234]');
    await one.run();
    assert.equal(one.account.has(name), !deleted);
    assert.equal(fs.existsSync(path.join(one.dir, name)), false);
    assert.equal(fs.existsSync(path.join(one.dir, 'account-removed', name)), !deleted);
  }
});

test('after the account began anew, nothing is carried while it is empty', async () => {
  const one = setup('cv.pdf', {was: 'old', here: 'changed', there: 'old'});
  await one.run();
  one.state.store = 'another';
  one.account.clear();
  fs.writeFileSync(path.join(one.dir, 'cv.pdf'), 'changed again');
  await one.run();
  assert.deepEqual((await one.run()).failed.map(each => each.name), ['move'], 'said, not silent');
  assert.equal(one.account.size, 0);
  assert.equal(fs.readFileSync(path.join(one.dir, 'cv.pdf'), 'utf8'), 'changed again');
});

test('once a move has filled the account begun anew, this computer joins it: the account first, and nothing of the old goes up', async () => {
  const one = setup('cv.pdf', {was: 'old', here: 'old', there: 'old'});
  fs.writeFileSync(path.join(one.dir, 'portrait.md'), 'only here');
  await one.run();
  one.state.store = 'another';
  one.state.filled = {acceptConsents: false};
  one.account.clear();
  one.account.set('cv.pdf', Buffer.from('from the new move'));
  fs.writeFileSync(path.join(one.dir, 'cv.pdf'), 'changed since here');
  assert.deepEqual((await one.run()).failed, []);
  await one.run();
  assert.equal(fs.readFileSync(path.join(one.dir, 'cv.pdf'), 'utf8'), 'from the new move');
  assert.equal(fs.readFileSync(path.join(one.dir, 'cv.pdf.before-account'), 'utf8'), 'changed since here');
  assert.equal(fs.readFileSync(path.join(one.dir, 'portrait.md'), 'utf8'), 'only here');
  assert.deepEqual([...one.account.keys()].sort(), ['cv.pdf']);
  assert.equal(changedHere(one.storage, one.cache), false);
});

test('a file set aside twice keeps both copies', async () => {
  const one = setup('cv.pdf', {was: 'old', here: 'old', there: 'old'});
  for (const version of ['first', 'second']) {
    fs.writeFileSync(path.join(one.dir, 'cv.pdf'), version);
    one.account.set('cv.pdf', Buffer.from(version));
    one.gone.length = 0;
    await one.run();
    one.account.delete('cv.pdf'); one.gone.push('cv.pdf');
    await one.run();
  }
  assert.deepEqual(fs.readdirSync(path.join(one.dir, 'account-removed')).sort().map(each => fs.readFileSync(path.join(one.dir, 'account-removed', each), 'utf8')), ['first', 'second']);
});

test('after a deletion no copy of the file is kept, and a kept copy never goes to the account', async () => {
  const one = setup('cv.pdf', {was: 'old', here: 'mine', there: 'theirs'});
  await one.run();
  const copies = () => fs.readdirSync(one.dir).filter(each => each.endsWith('.before-account'));
  assert.equal(copies().length, 1);
  await one.run();
  assert.deepEqual([...one.account.keys()], ['cv.pdf'], 'the copy stays on this computer');
  one.account.delete('cv.pdf'); one.gone.push('cv.pdf');
  await one.run();
  assert.deepEqual(copies(), []);
});

test('a file added again after its deletion was taken in is a new file', async () => {
  const one = setup('cv.pdf', {was: 'old', here: 'old', there: 'old'});
  one.account.delete('cv.pdf'); one.gone.push('cv.pdf');
  await one.run();
  fs.writeFileSync(path.join(one.dir, 'cv.pdf'), 'uploaded again');
  await one.run();
  assert.equal(one.account.get('cv.pdf').toString(), 'uploaded again');
});

test('a recording or a call\'s notes deleted in the account are deleted here; every other file is set aside', async () => {
  for (const [name, setAside] of [['recordings/call [abc].webm', false], ['interviews/one/notes.md', false], ['learned-words.json', true], ['data/linkedin-messages.json', true], ['cv.pdf', true]]) {
    const one = setup(name, {was: 'old', here: 'old', there: 'old'});
    one.account.delete(name); one.gone.push(name);
    await one.run();
    assert.equal(fs.existsSync(path.join(one.dir, name)), false, name);
    assert.equal(fs.existsSync(path.join(one.dir, 'account-removed', name)), setAside, name);
    assert.equal(one.everywhere().includes('old'), setAside, name);
  }
});

test('an entry that came down and was then removed elsewhere stays removed, and no kept copy holds it', async () => {
  const one = setup('sessions.json', {was: '[]', here: '[]', there: '[{"id":"secret"},{"id":"stays"}]'});
  await one.run();   // came down: noted at once
  fs.writeFileSync(path.join(one.dir, 'sessions.json.before-account'), '[{"id":"secret"},{"id":"only-in-copy"}]');
  fs.writeFileSync(path.join(one.dir, 'sessions.json'), '[{"id":"secret"},{"id":"stays"},{"id":"mine"}]');
  one.account.set('sessions.json', Buffer.from('[{"id":"stays"}]'));
  await one.run();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(one.dir, 'sessions.json'), 'utf8')).map(each => each.id).sort(), ['mine', 'stays']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(one.dir, 'sessions.json.before-account'), 'utf8')), [{id: 'only-in-copy'}]);
});
