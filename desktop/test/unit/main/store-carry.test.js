// Guard: data and privacy — the CV, letters, search settings and switches reach the account and another Mac, nothing private goes up, and nothing is deleted on a Mac (lib/store/carry.js).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import {carry} from '../../../lib/store/carry.js';
import {MOVED} from '../../../lib/desktop-ai-changes.js';

const plain = {encrypt: value => Buffer.from(value).toString('base64'), decrypt: value => Buffer.from(value, 'base64').toString()};
const sha = data => createHash('sha256').update(data).digest('hex');
function account() {
  const files = new Map(), settings = new Map(), state = {offline: false};
  const call = async (storage, entity, method, args = {}) => {
    if (state.offline && entity === 'files' && method !== 'list') throw new Error('offline');
    if (entity === 'sync') return true;
    if (entity === 'settings') return method === 'get' ? structuredClone(settings.get(args.id) ?? null) : void settings.set(args.id, structuredClone(args.data));
    if (method === 'list') return [...files].map(([name, data]) => ({app: '', name, size: data.length, sha256: sha(data)}));
    if (method === 'put') return void files.set(args.name, fs.readFileSync(args.path));
    if (method === 'delete') return void files.delete(args.name);
    fs.mkdirSync(path.dirname(args.path), {recursive: true});
    return void fs.writeFileSync(args.path, files.get(args.name));
  };
  return {files, settings, state, call};
}
function mac(shared) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-carry-')), plain);
  const cache = path.join(storage.dir, 'data', 'account', 'x');
  const write = (name, text) => storage.writeText(name, text);
  const added = [];
  return {storage, write, added, text: name => { try { return fs.readFileSync(path.join(storage.dir, name), 'utf8'); } catch { return null; } }, run: more => carry(storage, {call: shared.call, cache, boards: async () => [...added], ...more})};
}

test('what one Mac has reaches the account and a second Mac; a change goes back', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  one.write('cv.pdf', 'cv 1'); one.write('cv/assets/photo.png', 'p'); one.write('cover-letter/jobs/ab.pdf', 'l'); one.write('config/search.json', '{"roles":["made up"]}');
  one.storage.saveSettings({acceptConsents: false});
  await one.run();
  assert.deepEqual([...shared.files.keys()].sort(), ['cover-letter/jobs/ab.pdf', 'cv.pdf', 'cv/assets/photo.png']);
  await two.run();
  assert.equal(two.text('cv.pdf'), 'cv 1');
  assert.deepEqual(JSON.parse(two.text('config/search.json')), {roles: ['made up']});
  assert.equal(two.storage.settings().acceptConsents, false);
  two.write('cv.pdf', 'cv 2');
  await two.run(); await one.run();
  assert.equal(one.text('cv.pdf'), 'cv 2');
});

test('a file removed on one Mac is moved aside on the other, never deleted; an empty new Mac removes nothing', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  one.write('cv/style.css', 'a{}');
  await one.run(); await two.run();
  assert.deepEqual([...shared.files.keys()], ['cv/style.css']);
  fs.rmSync(path.join(one.storage.dir, 'cv', 'style.css'));
  await one.run(); await two.run();
  assert.deepEqual([shared.files.size, two.text('cv/style.css'), two.text('account-removed/cv/style.css')], [0, null, 'a{}']);
});

test('a second Mac with its own CV takes the account\'s and keeps its own beside it', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  one.write('cv.pdf', 'theirs'); two.write('cv.pdf', 'mine');
  await one.run(); await two.run();
  assert.deepEqual([two.text('cv.pdf'), two.text('cv.pdf.before-account')], ['theirs', 'mine']);
});

test('private and unjudged lines never go up, and another Mac adds to the judged questions instead of emptying them', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  const entry = (question, after) => ({question, after, undo: MOVED});
  const judged = {'notice period?': {sensitive: false, sensitiveRule: 99}, 'your religion?': {sensitive: true}, 'may you work here?': {asks: 'permit', reuse: 'details', sensitive: false}};
  one.storage.saveSettings({questionVerdicts: judged, desktopAiChanges: [entry('Notice period?', 'a month'), entry('Your religion?', 'x'), entry('Never judged?', 'y')]});
  await one.run();
  assert.ok(shared.settings.get('unconfirmed_lines').lines.every(line => line.question !== 'Your religion?' && line.question !== 'Never judged?'));
  assert.ok(shared.settings.get('permit_questions').permit.length);
  await two.run();
  assert.ok(shared.settings.get('permit_questions').permit.length);
});

test('the added job boards go up as the upload sends them; a Mac that has none yet overwrites nothing; taking the last one out is carried', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  one.added.push({url: 'https://example.com/board', name: 'Made up'});
  await one.run(); await two.run();
  assert.deepEqual(shared.settings.get('boards'), {boards: [{url: 'https://example.com/board', name: 'Made up'}]});
  one.added.length = 0;
  await one.run();
  assert.deepEqual(shared.settings.get('boards'), {boards: []});
});

test('while a move is on, nothing is carried', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'cv');
  assert.deepEqual(await one.run({moving: () => true}), {up: [], down: [], failed: []});
  assert.equal(shared.files.size + shared.settings.size, 0);
});

test('a file that does not go is said, and goes the next time', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'cv');
  shared.state.offline = true;
  assert.deepEqual((await one.run()).failed.map(each => each.name), ['cv.pdf']);
  shared.state.offline = false;
  assert.ok((await one.run()).up.includes('cv.pdf'));
});

test('a refresh or a file list that fails is said like any other step, and the rest still goes', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'cv');
  one.storage.saveSettings({acceptConsents: true});
  const failing = (refused) => one.run({call: (storage, entity, method, args) => (`${entity}.${method}` === refused ? Promise.reject(new Error('made up: no network')) : shared.call(storage, entity, method, args))});
  assert.deepEqual((await failing('sync.refresh')).failed.map(each => each.name), ['refresh']);
  const listless = await failing('files.list');
  assert.deepEqual(listless.failed.map(each => each.name), ['files']);
  assert.ok(listless.up.includes('fill_switches'));
});

test('a Mac with no boards yet never empties the account\'s, however often it carries', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  one.added.push({url: 'https://example.com/board', name: 'Made up'});
  await one.run(); await two.run(); await two.run(); await two.run();
  assert.equal(shared.settings.get('boards').boards.length, 1);
});

test('a file that cannot be read for a moment is left alone, never taken for a removed one', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'cv'); one.write('cv/tailored/made-up.json', '{}');
  await one.run();
  const dir = one.storage.dir;
  fs.rmSync(path.join(dir, 'cv.pdf')); fs.mkdirSync(path.join(dir, 'cv.pdf'));   // reading it now fails, on every system
  fs.rmSync(path.join(dir, 'cv/tailored'), {recursive: true}); fs.writeFileSync(path.join(dir, 'cv/tailored'), 'x');   // and so does listing this folder
  const result = await one.run();
  assert.deepEqual([...shared.files.keys()].sort(), ['cv.pdf', 'cv/tailored/made-up.json']);
  assert.deepEqual(result.failed.map(each => each.name).sort(), ['cv.pdf', 'cv/tailored']);
});
