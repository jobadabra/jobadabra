// Guard: data and privacy — the CV, letters, search settings and switches reach the account and another Mac, nothing private goes up, and nothing is deleted on a Mac (lib/store/carry.js).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import {startAccountCarry} from '../../../lib/account-carry.js';
import {bringFiles} from '../../../lib/store/bring-files.js';
import {levelWithAccount} from '../../../lib/server-move-back.js';
import {bookAfterMove, carry, changedHere, heldNow} from '../../../lib/store/carry.js';
import {LARGEST} from '../../../lib/store/carried-files.js';
import {MOVED} from '../../../lib/desktop-ai-changes.js';
import {forget, forgotten, noteRemoval} from '../../../lib/store/forgotten.js';

const plain = {encrypt: value => Buffer.from(value).toString('base64'), decrypt: value => Buffer.from(value, 'base64').toString()};
const sha = data => createHash('sha256').update(data).digest('hex');
function account() {
  const files = new Map(), revs = new Map(), gone = new Set(), settings = new Map(), state = {offline: false, fails: null, meanwhile: null, puts: []};
  // As the site: a change that names another version than the one there is refused (jobadabra-web shared/store/account-files.js).
  const moved = (name, base) => { if (base !== undefined && base !== (files.has(name) ? revs.get(name) || 1 : 0)) throw new Error('moved'); };
  const call = async (storage, entity, method, args = {}) => {
    if (state.offline && entity === 'files' && method !== 'held' && method !== 'gone') throw new Error('offline');
    if (entity === 'sync') return method === 'store' ? 'first' : true;
    if (entity === 'interviews') return [];
    if (entity === 'settings') return method === 'get' ? structuredClone(settings.get(args.id) ?? null) : void settings.set(args.id, structuredClone(args.data));
    if (method === 'held' || method === 'list') return [...files].map(([name, data]) => ({app: '', name, size: data.length, sha256: sha(data), rev: revs.get(name) || 1}));
    if (method === 'put') {
      if (state.fails?.(args.name)) throw new Error('made up: cut off');
      state.meanwhile?.(args.name);
      moved(args.name, args.base);
      const whole = fs.readFileSync(args.path);
      state.puts.push(args.name);
      revs.set(args.name, (revs.get(args.name) || 1) + 1);
      return void files.set(args.name, args.size === undefined ? whole : whole.subarray(args.from, args.from + args.size));
    }
    if (method === 'gone') return args.names.filter(each => gone.has(each));
    if (method === 'delete') { state.meanwhile?.(args.name); moved(args.name, args.base); gone.add(args.name); return void files.delete(args.name); }
    fs.mkdirSync(path.dirname(args.path), {recursive: true});
    if (!files.has(args.name)) return false;
    fs.writeFileSync(args.path, state.broken ? files.get(args.name).subarray(1) : files.get(args.name));
    return true;
  };
  const theirs = (name, text) => { files.set(name, Buffer.from(text)); revs.set(name, (revs.get(name) || 1) + 1); };   // another computer's upload
  return {files, settings, state, theirs, call};
}
function mac(shared) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-carry-')), plain);
  const cache = path.join(storage.dir, 'data', 'account', 'x');
  const write = (name, text) => storage.writeText(name, text);
  const added = [];
  return {storage, write, added, text: name => { try { return fs.readFileSync(path.join(storage.dir, name), 'utf8'); } catch { return null; } }, cache, run: more => carry(storage, {call: shared.call, cache, boards: async () => [...added], agreed: () => true, ...more})};
}

test('what one Mac has reaches the account and a second Mac; a change goes back', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  one.write('cv.pdf', 'cv 1'); one.write('cv/assets/photo.png', 'p'); one.write('cover-letter/jobs/ab.pdf', 'l'); one.write('config/search.json', '{"roles":["made up"]}');
  one.storage.saveSettings({acceptConsents: false});
  await one.run();
  assert.deepEqual([...shared.files.keys()].sort(), ['config/search.json', 'cover-letter/jobs/ab.pdf', 'cv.pdf', 'cv/assets/photo.png']);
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
  noteRemoval(one.storage, 'cv/style.css');   // the app's own removal
  await one.run(); await two.run();
  assert.deepEqual([shared.files.size, two.text('cv/style.css'), two.text('account-removed/cv/style.css')], [0, null, 'a{}']);
});

test('a second Mac with its own CV takes the account\'s and keeps its own beside it', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  one.write('cv.pdf', 'theirs'); two.write('cv.pdf', 'mine');
  await one.run(); await two.run();
  assert.deepEqual([two.text('cv.pdf'), two.text('cv.pdf.before-account')], ['theirs', 'mine']);
});

test('every unconfirmed line goes up, private ones too, and another Mac adds to the judged questions instead of emptying them', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  const entry = (question, after) => ({question, after, undo: MOVED});
  const judged = {'notice period?': {sensitive: false, sensitiveRule: 99}, 'your religion?': {sensitive: true}, 'may you work here?': {asks: 'permit', reuse: 'details', sensitive: false}};
  one.storage.saveSettings({questionVerdicts: judged, desktopAiChanges: [entry('Notice period?', 'a month'), entry('Your religion?', 'x'), entry('Never judged?', 'y')]});
  await one.run();
  assert.deepEqual(shared.settings.get('unconfirmed_lines').lines.map(line => line.question), ['Notice period?', 'Your religion?', 'Never judged?']);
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

test('after a move, a CV changed here since goes up; it is not replaced by the one that moved', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'as moved'); shared.files.set('cv.pdf', Buffer.from('as moved'));
  bookAfterMove(one.storage, path.join(one.storage.dir, 'data', 'account', 'x'), heldNow(one.storage, undefined));
  one.write('cv.pdf', 'changed since');
  const done = await one.run();
  assert.deepEqual([done.failed, one.text('cv.pdf'), String(shared.files.get('cv.pdf'))], [[], 'changed since', 'changed since']);
});

test('a refresh or a file list that fails is said like any other step, and the rest still goes', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'cv');
  one.storage.saveSettings({acceptConsents: true});
  const failing = (refused) => one.run({call: (storage, entity, method, args) => (`${entity}.${method}` === refused ? Promise.reject(new Error('made up: no network')) : shared.call(storage, entity, method, args))});
  assert.deepEqual((await failing('sync.refresh')).failed.map(each => each.name), ['refresh']);
  const listless = await failing('files.held');
  assert.deepEqual(listless.failed.map(each => each.name), ['files']);
  assert.ok(listless.up.includes('fill_switches'));
});

test('a Mac with no boards yet never empties the account\'s, however often it carries', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  one.added.push({url: 'https://example.com/board', name: 'Made up'});
  await one.run(); await two.run(); await two.run(); await two.run();
  assert.equal(shared.settings.get('boards').boards.length, 1);
});

test('a file that cannot be read for a moment is left alone, never taken for a removed one', async t => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'cv'); one.write('cv/tailored/made-up.json', '{}');
  await one.run();
  one.write('cv.pdf', 'changed, so it is read again');
  const locked = code => Object.assign(new Error('made up: locked'), {code});
  const open = fs.openSync, list = fs.readdirSync;
  t.mock.method(fs, 'openSync', (file, ...rest) => { if (String(file).endsWith('cv.pdf')) throw locked('EBUSY'); return open(file, ...rest); });
  t.mock.method(fs, 'readdirSync', (dir, ...rest) => { if (String(dir).endsWith('tailored')) throw locked('EACCES'); return list(dir, ...rest); });
  const result = await one.run();
  assert.deepEqual([...shared.files.keys()].sort(), ['cv.pdf', 'cv/tailored/made-up.json']);
  assert.deepEqual(result.failed.map(each => each.name).sort(), ['cv.pdf', 'cv/tailored']);
});

const big = (storage, name, bytes) => { const file = path.join(storage.dir, name); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, bytes); };

test('a new recording, a new form answer and a changed CV all arrive, and a second Mac gets them whole', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  one.write('cv.pdf', 'as moved');
  await one.run();
  const call = Buffer.alloc(LARGEST + 5, 3);
  big(one.storage, 'recordings/call.pcm', call); big(one.storage, 'interviews/a.webm', Buffer.from('made up sound'));
  one.write('answer-chains/x.json', '{"made":"up"}'); one.write('cv.pdf', 'changed');
  assert.equal(changedHere(one.storage, one.cache), true);
  assert.deepEqual((await one.run()).failed, []);
  assert.equal(changedHere(one.storage, one.cache), false, 'nothing is left to carry');
  assert.deepEqual([...shared.files.keys()].filter(name => name.startsWith('recordings/')), ['recordings/call.pcm.piece-001-of-002', 'recordings/call.pcm.piece-002-of-002']);
  assert.equal(String(shared.files.get('cv.pdf')), 'changed');
  assert.ok(shared.files.has('answer-chains/x.json') && shared.files.has('interviews/a.webm'));
  await two.run();
  assert.ok(fs.readFileSync(path.join(two.storage.dir, 'recordings/call.pcm')).equals(call));
});

test('a large file cut off half way goes on where it stopped, and half a file is never taken for a removed or a whole one', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  big(one.storage, 'recordings/call.webm', Buffer.alloc(LARGEST + 5, 4));
  await one.run(); await two.run();
  big(one.storage, 'recordings/call.webm', Buffer.alloc(LARGEST * 2 + 5, 5));
  shared.state.fails = name => name.endsWith('002-of-003');
  assert.deepEqual((await one.run()).failed.map(each => each.name), ['recordings/call.webm']);
  await two.run();
  assert.equal(fs.statSync(path.join(two.storage.dir, 'recordings/call.webm')).size, LARGEST + 5, 'the second Mac keeps the one it has');
  shared.state.fails = null; shared.state.puts.length = 0;
  assert.deepEqual((await one.run()).failed, []);
  assert.deepEqual(shared.state.puts, ['recordings/call.webm.piece-002-of-003', 'recordings/call.webm.piece-003-of-003'], 'the first piece is not sent again');
  assert.deepEqual([...shared.files.keys()].filter(name => name.startsWith('recordings/')).length, 3, 'the old pieces are gone');
});

test('without the yes that says everything goes, nothing of this Mac goes up or is deleted there', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'cv'); await one.run();
  fs.rmSync(path.join(one.storage.dir, 'cv.pdf'));
  one.write('recordings/call.webm', 'made up'); one.storage.saveSettings({acceptConsents: false, clickDropdowns: false});
  const rows = JSON.stringify([...shared.settings]);
  await one.run({agreed: () => false});
  assert.deepEqual([[...shared.files.keys()], JSON.stringify([...shared.settings])], [['cv.pdf'], rows]);
});

test('nothing on the account turns on what would let this Mac send more, and a key named there is never written', async () => {
  const shared = account(), one = mac(shared);
  shared.settings.set('preferences', {theme: 'dark', accountAutomation: {on: true}, apply: {mode: 'auto'}});
  shared.settings.set('fill_switches', {acceptConsents: true, clickDropdowns: true, allowIneligible: true});
  shared.files.set('secrets.json', Buffer.from('made up')); shared.files.set('cv/../secrets.json', Buffer.from('made up'));
  await one.run();
  const mine = one.storage.settings();
  assert.deepEqual([mine.theme, mine.accountAutomation, mine.apply?.mode, mine.apply?.allowIneligible || false], ['dark', undefined, undefined, false]);
  assert.equal(one.text('secrets.json'), null);
});

test('a piece is as large here as the move cuts it', () => {
  const python = fs.readFileSync(new URL('../../../../src/stores/move_own.py', import.meta.url), 'utf8');
  assert.equal(Number(/^LARGEST = ([\d_]+)/m.exec(python)[1].replaceAll('_', '')), LARGEST);
});

test('a recording or a form answer that is merely gone here stays on the account; a removed CV leaves it', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'cv'); one.write('recordings/call.webm', 'made up'); one.write('answer-chains/x.json', '{}');
  await one.run();
  for (const name of ['cv.pdf', 'recordings', 'answer-chains']) fs.rmSync(path.join(one.storage.dir, name), {recursive: true});
  noteRemoval(one.storage, 'cv.pdf');
  assert.deepEqual((await one.run()).failed, []);
  assert.deepEqual([...shared.files.keys()].sort(), ['answer-chains/x.json', 'recordings/call.webm']);
});

test('a recording deleted offline leaves the account when the computer is back, all its pieces, and another Mac never sends it up again', async () => {
  const shared = account(), one = mac(shared), two = mac(shared), three = mac(shared);
  const call = 'recordings/Call [abcd1234].webm';
  one.write(call, 'made up sound'); one.write('recordings/Other [ffff0000].webm', 'kept');
  one.write('interviews/d1/meta.json', '{}');
  await one.run(); await two.run();
  shared.files.set(`${call}.piece-001-of-002`, Buffer.from('a'));   // a half-sent second copy of the same name: its pieces go too
  three.write(call, 'made up sound');   // a copy this Mac never carried
  fs.rmSync(path.join(one.storage.dir, call));
  forget(one.storage, 'recordings/*[abcd1234]', 'interviews/d1/');
  fs.rmSync(path.join(one.storage.dir, 'interviews'), {recursive: true});
  assert.equal(changedHere(one.storage, one.cache), true);
  shared.state.offline = true;
  assert.ok((await one.run()).failed.length);
  assert.ok(shared.files.has(call));
  shared.state.offline = false;
  await one.run();   // the list is on disk: a restart keeps it
  assert.deepEqual([...shared.files.keys()], ['recordings/Other [ffff0000].webm']);
  assert.equal(changedHere(one.storage, one.cache), false);
  await three.run(); await two.run();
  assert.deepEqual([...shared.files.keys()], ['recordings/Other [ffff0000].webm']);
  for (const mac_ of [two, three]) {
    assert.equal(mac_.text(call), null);
    assert.equal(mac_.text(`account-removed/${call}`), null, 'really deleted, not set aside');
    assert.equal(mac_.text('recordings/Other [ffff0000].webm'), 'kept');
  }
});

test('a recording named with the whole id leaves the account too', async () => {
  const shared = account(), one = mac(shared), call = 'recordings/Call [abcd1234567812341234123456789012].webm';
  one.write(call, 'made up sound'); await one.run();
  fs.rmSync(path.join(one.storage.dir, call));
  forget(one.storage, 'recordings/*[abcd1234567812341234123456789012]');
  await one.run();
  assert.deepEqual([...shared.files.keys()], []);
  assert.equal(one.text(call), null, 'not downloaded again');
});

test('two looks at once run one after the other', async () => {
  const shared = account(), one = mac(shared);
  let inside = 0, most = 0;
  const call = async (...args) => {
    if (args[1] !== 'sync' || args[2] !== 'refresh') return shared.call(...args);
    most = Math.max(most, ++inside);
    await new Promise(done => setTimeout(done, 20));
    inside -= 1;
    return shared.call(...args);
  };
  await Promise.all([one.run({call}), one.run({call})]);
  assert.equal(most, 1);
});

test('a row from the account can only name drafts and recordings of one interview', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'cv'); one.write('recordings/Call [abcd1234].webm', 'x');
  shared.settings.set('forgotten', {entries: ['cv.pdf', 'recordings/*', 'interviews/', '', 'recordings/*[]']});
  await one.run();
  assert.equal(one.text('cv.pdf'), 'cv');
  assert.equal(one.text('recordings/Call [abcd1234].webm'), 'x');
  assert.ok(forgotten(one.storage).includes('cv.pdf'));
});

test('the minute\'s look and "Move back" starting at the same moment take turns: a file goes up once, and both finish', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'made up');
  one.storage.saveSettings({store: 'server', storeConsent: {yes: {version: 4, at: '2027-01-01T10:00:00Z', account: 'acc_made_up'}, owed: 0}});
  one.storage.setSecret('JOBADABRA_DEVICE_TOKEN', 'DT1.made.up'); one.storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc_made_up');
  const call = async (...args) => { await new Promise(done => setImmediate(done)); return shared.call(...args); };   // every answer takes a turn, so two runs would interleave
  const said = [];
  startAccountCarry({storage: one.storage, every: () => null, call, log: (...line) => said.push(line)});   // its first look starts at once
  const back = await levelWithAccount(one.storage, {call});
  assert.deepEqual([back.failed, said, shared.state.puts.filter(name => name === 'cv.pdf')], [[], [], ['cv.pdf']]);
});

test('what came down is not what the account listed: the file here stays, and the next look fetches it again', async () => {
  const shared = account(), one = mac(shared), two = mac(shared);
  one.write('cv.pdf', 'cv 1');
  await one.run(); await two.run();
  one.write('cv.pdf', 'cv 2');
  await one.run();
  shared.state.broken = true;
  assert.equal((await two.run()).failed[0].name, 'cv.pdf');
  assert.equal(two.text('cv.pdf'), 'cv 1');
  shared.state.broken = false;
  await two.run();
  assert.equal(two.text('cv.pdf'), 'cv 2');
});

// Guard: data — a recording cannot be made again. One computer; the upload is cut between two pieces and the app starts anew.
test('a recording cut off between two pieces is never taken for whole, and is sent until the account holds it all', async () => {
  const shared = account(), one = mac(shared);
  const file = path.join(one.storage.dir, 'recordings', 'r.pcm'), whole = () => Buffer.concat([...shared.files.keys()].sort().map(name => shared.files.get(name)));
  const anew = () => carry(createStorage(one.storage.dir, plain), {call: shared.call, cache: one.cache, boards: async () => [], agreed: () => true});
  const brought = async () => { const other = mac(shared); const got = await bringFiles(other.storage, {call: shared.call}); return {got, file: path.join(other.storage.dir, 'recordings', 'r.pcm')}; };
  fs.mkdirSync(path.dirname(file), {recursive: true});
  for (const [size, cut] of [[LARGEST + 5, '.piece-002-of-002'], [LARGEST * 2 + 5, '.piece-002-of-003']]) {   // first sent, then grown
    fs.writeFileSync(file, Buffer.alloc(size, 7));
    shared.state.fails = name => name.endsWith(cut);
    assert.equal((await anew()).failed.length, 1);
    const half = await brought();
    assert.deepEqual([half.got.brought, fs.existsSync(half.file)], [[], false], 'nothing takes the half one');
    shared.state.fails = null;
    assert.deepEqual((await anew()).failed, []);
    assert.ok(whole().equals(fs.readFileSync(file)), 'the account holds the whole file, and nothing else of it');
    assert.ok((await brought()).got.brought.includes('recordings/r.pcm'));
  }
});

test('another computer uploads after this round read the account: the newer file is not written over, and the next look keeps both', async () => {
  const shared = account(), one = mac(shared);
  one.write('cv.pdf', 'cv 1');
  await one.run();
  one.write('cv.pdf', 'mine');
  shared.state.meanwhile = () => { shared.state.meanwhile = null; shared.theirs('cv.pdf', 'theirs'); };
  assert.deepEqual((await one.run()).failed.map(each => each.name), ['cv.pdf']);
  assert.equal(String(shared.files.get('cv.pdf')), 'theirs');
  await one.run();
  assert.deepEqual([String(shared.files.get('cv.pdf')), one.text(`cv.pdf.${sha('theirs').slice(0, 8)}.before-account`)], ['mine', 'theirs']);
});
