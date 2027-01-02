// Guard: data — opening Your details must never lose or double a Profile line: nothing starts while a move runs, a save that is refused part way keeps every line,
// and a line that cannot be held word for word stays where it is (2 Jan 2027, the owner's log: "Your details move: N line(s) did not save" at every start).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import * as store from '../../../lib/store/index.js';
import * as sections from '../../../lib/profile-sections.js';
import {move} from '../../../lib/profile-move.js';
import {FOLDER, moveToThisComputer, oneAtATime} from '../../../lib/home-move.js';
import {registerDetailsFactsHandlers} from '../../../lib/details-facts-handlers.js';
import {fakeNotion} from '../../fake-notion.js';

const plain = {encrypt: v => v, decrypt: v => v};
const fresh = settings => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-safe-')), plain); s.saveSettings(settings); return s; };
const sqlite = () => ({storage: fresh({store: 'sqlite'}), fetcher: undefined});
const notion = () => {
  const fake = fakeNotion(), storage = fresh({store: 'notion', notionIds: {NOTION_PROFILE_PAGE_ID: 'profile', NOTION_ANSWERS_PAGE_ID: 'answers'}});
  storage.setSecret('NOTION_TOKEN', 'secret');
  return {storage, fetcher: fake.fetcher};
};
const pageOf = ({storage, fetcher}, name = 'profile') => store.openStore(storage, {fetcher}).page(name);
const LINES = [{label: 'Notice period', value: '2 months'}, {label: 'Salary', value: '100 CHF'}];

for (const [name, make] of [['this computer', sqlite], ['notion', notion]]) {
  test(`${name}: a save whose insert is refused keeps every line`, async () => {
    const home = make();
    await sections.save(home.storage, 'availability', LINES, home.fetcher);
    const refusing = async (url, init) => { if (init?.method === 'PATCH' && init.body?.includes('children')) throw new Error('Your data is moving.'); return home.fetcher(url, init); };
    if (home.fetcher) await assert.rejects(sections.save(home.storage, 'availability', [{label: 'Notice period', value: '1 month'}], refusing));
    else {
      const file = path.join(home.storage.dir, 'profile.md'), mode = fs.statSync(file).mode;
      fs.chmodSync(home.storage.dir, 0o500); fs.chmodSync(file, 0o400);
      try { await assert.rejects(sections.save(home.storage, 'availability', [{label: 'Notice period', value: '1 month'}])); } finally { fs.chmodSync(home.storage.dir, 0o700); fs.chmodSync(file, mode); }
    }
    assert.deepEqual((await sections.read(home.storage, home.fetcher)).availability, LINES);
  });

  test(`${name}: lines without "label: value" survive a rewrite, and a filled one is not doubled`, async () => {
    const home = make(), page = pageOf(home);
    const heading = await page.appendHeading(sections.SECTIONS.availability);
    await page.insertAfter(heading, ['Ask me about relocation first', 'Start date:', 'Salary: 90 CHF']);
    await sections.save(home.storage, 'availability', [{label: 'Salary', value: '100 CHF'}, {label: 'Start date', value: 'May'}], home.fetcher);
    const texts = (await page.blocks()).map(block => block.text);
    assert.deepEqual(texts.slice(1), ['Salary: 100 CHF', 'Start date: May', 'Ask me about relocation first']);
  });
}

test('lines that read back otherwise are taken out again: the old ones stay, once', async () => {
  const home = notion();
  await sections.save(home.storage, 'availability', LINES, home.fetcher);
  const cutting = (url, init) => home.fetcher(url, init?.body ? {...init, body: init.body.replace('1 month', '1 mon')} : init);
  await assert.rejects(sections.save(home.storage, 'availability', [{label: 'Notice period', value: '1 month'}], cutting));
  assert.deepEqual((await sections.read(home.storage, home.fetcher)).availability, LINES);
});

test('this computer keeps a line past the Notion cut whole, and saving it again is no failure', async () => {
  const home = sqlite(), long = [{label: 'Notice period', value: 'soon '.repeat(500).trim()}];
  await sections.save(home.storage, 'availability', long);
  await sections.save(home.storage, 'availability', long);
  assert.deepEqual((await sections.read(home.storage)).availability, long);
});

test('a read-back that fails once takes the new lines out again; one that stays down leaves both', async () => {
  for (const [fails, times] of [[1, 1], [Infinity, 2]]) {
    const home = notion();
    await sections.save(home.storage, 'availability', LINES, home.fetcher);
    let written = false, failed = 0;
    const dropping = async (url, init) => {
      if (init?.body?.includes('children')) written = true;
      else if (written && failed < fails) { failed++; throw new Error('fetch failed'); }
      return home.fetcher(url, init);
    };
    await assert.rejects(sections.save(home.storage, 'availability', [{label: 'Notice period', value: '1 month'}], dropping));
    const now = (await sections.read(home.storage, home.fetcher)).availability;
    assert.equal(now.filter(line => line.label === 'Notice period').length, times);
    assert.ok(now.some(line => line.value === '2 months'), 'the old line is never lost');
  }
});

const ai = calls => ({client: {messages: {create: async request => {
  const items = JSON.parse(request.messages[0].content);
  calls.push(items.length);
  return {content: [{type: 'text', text: JSON.stringify({items: items.map(({id}) => ({id, home: 'availability', topic: id, clarity: 'clear'}))})}]};
}}}});
const copy = async () => ({dir: 'copy'});

test('a line a section cannot hold word for word stays where it is, and nothing is added twice', async () => {
  const home = sqlite(), calls = [];
  await pageOf(home).write('## Targets\n| Question | Answer |\n|---|---|\n| Relocation: Zurich | yes |\n- Start: May (note: or June)\n- Notice period: 2 months\n');
  const done = await move(home.storage, {ai: ai(calls), copy});
  assert.equal(done.moved, 1);
  const text = await pageOf(home).text();
  for (const kept of ['Relocation: Zurich | yes', 'Start: May (note: or June)']) assert.equal(text.split(kept).length, 2, kept);
  assert.equal(text.split('2 months').length, 2);
});

test('a try that could not be checked is not repeated for the same lines: no AI call, no copy, nothing added', async () => {
  const home = sqlite(), calls = [];
  await pageOf(home).write('## Targets\n- Notice period: 2 months\n');
  const lost = async () => [];   // a writer whose lines never arrive
  await assert.rejects(move(home.storage, {ai: ai(calls), copy, save: lost}), /did not save/);
  const text = await pageOf(home).text();
  assert.equal((await move(home.storage, {ai: ai(calls), copy, save: lost})).stopped, true);
  assert.deepEqual([calls.length, await pageOf(home).text()], [1, text]);
  await pageOf(home).write('## Targets\n- Notice period: 2 months\n- Salary: 100 CHF\n');   // other lines: tried again
  assert.equal((await move(home.storage, {ai: ai(calls), copy})).moved, 2);
});

test('the move writes one of each back into a section that a cut-off save left with a line twice', async () => {
  const home = sqlite();
  await pageOf(home).write(`## ${sections.SECTIONS.availability}\n- Salary: 100 CHF\n- Salary: 100 CHF\n## Targets\n- Notice period: 2 months\n`);
  assert.equal((await move(home.storage, {ai: ai([]), copy})).moved, 1);
  assert.deepEqual((await sections.read(home.storage)).availability.map(line => line.value), ['100 CHF', '2 months']);
});

function opened(home, calls) {
  const handlers = {};
  registerDetailsFactsHandlers({ipcMain: {handle: (name, fn) => { handlers[name] = (...args) => fn(null, ...args); }}, storage: home.storage, DEMO: false,
    connected: () => true, needsNotion: () => null, log: () => {}, ai: () => ai(calls), copy});
  return handlers;
}

test('while a move runs, opening Your details asks no AI and changes nothing', async () => {
  const home = sqlite(), calls = [], handlers = opened(home, calls);
  await pageOf(home).write('## Targets\n- Notice period: 2 months\n');
  const before = await pageOf(home).text();
  let end;
  const moving = oneAtATime(() => new Promise(done => { end = done; }));
  const got = await handlers.detailsFacts();
  assert.deepEqual([got.ok, calls.length, await pageOf(home).text()], [true, 0, before]);
  end();
  await moving;
  await handlers.detailsFacts();
  assert.ok(calls.length > 0, 'after the move it runs');
});

test('a move begun during an open does not pause, compare or switch until the open ends', async () => {
  const home = sqlite(), handlers = opened(home, []);
  let release;
  const gate = new Promise(done => { release = done; });
  const slow = {client: {messages: {create: async () => { await gate; return {content: [{type: 'text', text: '{"items":[]}'}]}; }}}};
  registerDetailsFactsHandlers({ipcMain: {handle: (name, fn) => { handlers[name] = () => fn(null); }}, storage: home.storage, DEMO: false, connected: () => true, needsNotion: () => null, log: () => {}, ai: () => slow, copy});
  await pageOf(home).write('## Targets\n- Notice period: 2 months\n');
  const leaving = notion().storage;
  let passes = 0;
  const run = async storage => {
    passes++;
    fs.mkdirSync(storage.path(FOLDER), {recursive: true});
    return {code: 0, stdout: JSON.stringify({ok: true, counts: {}, joined: [], left: []})};
  };
  const open = handlers.detailsFacts();
  const moving = moveToThisComputer(leaving, {run, log: () => {}});
  await new Promise(done => setTimeout(done, 100));
  assert.deepEqual([passes, leaving.settings().store], [1, 'notion']);   // the first copy only: the app works on meanwhile
  release();
  const [, done] = await Promise.all([open, moving]);
  assert.deepEqual([done.ok, passes, leaving.settings().store], [true, 2, 'sqlite']);
});
