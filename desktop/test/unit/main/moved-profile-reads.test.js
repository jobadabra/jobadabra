// A Profile moved from Notion says the same facts as it did there: one made-up page, read from (a fake) Notion and again from the text the real move writes
// (src/stores/notion_blocks.py), through every reader of its facts. Guard for 2 Jan 2027: "\[per country\]" emptied the work-eligibility table.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import * as contact from '../../../lib/contact.js';
import {factsOf, workTable} from '../../../lib/base-facts.js';
import * as sections from '../../../lib/profile-sections.js';
import * as questions from '../../../lib/questions.js';
import {refreshRights} from '../../../lib/rights-refresh.js';
import {createStorage} from '../../../lib/storage.js';
import {openStore} from '../../../lib/store/index.js';
import {profileTexts} from '../../../lib/strategy-settings.js';
import * as md from '../../../lib/store/markdown-page.js';
import {FILE, rightsOf} from '../../../lib/work-rights.js';
import {tableOf} from '../../../lib/work-table.js';
import {detailsLine} from '../../../renderer/strategy-parts.js';
import {fakeNotion} from '../../fake-notion.js';
import {textAsWords} from '../../../lib/store/markdown-page.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const python = process.env.JOBADABRA_CHECK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const PROFILE = ['## 📇 Contact details', 'First name: Alex', 'Last name: Example', 'Email: alex_b@example.com', 'LinkedIn: https://www.linkedin.com/in/alex_example/', 'Website: https://example.com/*alex*',
  '## 🛂 Work eligibility', 'Nationality: Norway [per country]', 'EU / EEA + Switzerland: yes, freely [per country]', 'United Kingdom: no, needs sponsorship [per country]', 'Canada: yes, with a permit [per country]',
  '## 💶 Availability & compensation', 'Notice period: 2 months [duration]', 'Target: 90000 EUR/year gross (note: a target, [not] a posted field) [salary]',
  '## 🗣️ Languages', 'English: C1 [language]', 'Spanish: native [language]', 'Languages I can work in (note): English (working language)',
  '## 🙋 Office days & declarations', 'Office days: 3 | 4 a week', 'Tools: C#, `git`, a\\b, 5 * 3, snake_case > camelCase'];
const ANSWERS = ['## Questions', 'Title: ❓ (asked by Acme) [pick one: Mr | Mrs]', 'Why us: I like [brackets] and *stars*', '1. not a list',
  {table: [['Question', 'Answer'], ['Driving licence [yes/no]', '❓ to confirm'], ['Shift | nights', 'Yes [weekends]']], header: true}];
const LINKED = /(https?:\/\/\S+|\S+@\S+)/;

// Notion's own blocks for these lines, an address being the link Notion makes of it, then the move's Markdown for them.
function moved(lines) {
  const parts = text => text.split(LINKED).filter(Boolean).map(piece => ({type: 'text', text: {content: piece, ...(LINKED.test(piece) ? {link: {url: piece.includes('://') ? piece : `mailto:${piece}`}} : {})}}));
  const blocks = lines.map(line => {
    if (line.table) return {type: 'table', table: {has_column_header: true, children: line.table.map(cells => ({type: 'table_row', table_row: {cells: cells.map(parts)}}))}};
    const heading = line.match(/^## (.*)$/), type = heading ? 'heading_2' : 'bulleted_list_item';
    return {type, [type]: {rich_text: parts(heading ? heading[1] : line)}};
  });
  const run = spawnSync(python, ['-c', 'import json, sys; from src.stores.notion_blocks import to_markdown; sys.stdout.write(to_markdown(json.load(sys.stdin)))'],
    {cwd: root, input: JSON.stringify(blocks), encoding: 'utf8', env: {...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8'}});
  assert.equal(run.status, 0, run.stderr);
  return `${run.stdout.replace(/\r\n/g, "\n")}\n`;   // Windows: a text stream's own line ends
}
function storageWith(settings, secrets = {}) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-moved-')), {encrypt: value => value, decrypt: value => value});
  storage.saveSettings(settings);
  for (const [name, value] of Object.entries(secrets)) storage.setSecret(name, value);
  return storage;
}
function inNotion(lines = PROFILE) {
  const profile = fakeNotion(lines, {prefix: 'p'}), answers = fakeNotion(ANSWERS, {prefix: 'a'});
  const fetcher = (url, init) => (/blocks\/(a|answers)/.test(url) ? answers : profile).fetcher(url, init);
  return {storage: storageWith({store: 'notion', notionIds: {NOTION_PROFILE_PAGE_ID: 'profile', NOTION_ANSWERS_PAGE_ID: 'answers'}}, {NOTION_TOKEN: 'secret'}), fetcher};
}
async function onThisMac(lines = PROFILE) {
  const storage = storageWith({store: 'sqlite'});
  await openStore(storage).page('profile').write(moved(lines));
  await openStore(storage).page('answers').write(moved(ANSWERS));
  return {storage};
}
const withoutIds = items => items.map(({key, ...rest}) => rest);

test('every reader gets the same facts from a moved Profile as from Notion', async () => {
  const before = inNotion(), after = await onThisMac();
  assert.match(after.storage.readText('profile.md'), /\\\[per country\\\]/);   // the text is stored as the move writes it
  const all = async ({storage, fetcher}) => {
    const found = await sections.read(storage, fetcher);
    return {contact: await contact.read(storage, fetcher), found, facts: await factsOf(storage, fetcher), rights: rightsOf(found.eligibility), line: detailsLine(found),
      asked: withoutIds(await questions.list(storage, fetcher))};
  };
  const notion = await all(before), mac = await all(after);
  assert.deepEqual(mac, notion);
  assert.deepEqual(notion.found.languages[0], {label: 'English', value: 'C1', kind: 'language'});   // the comparison itself is not two empty readings
  assert.equal(notion.contact.email, 'alex_b@example.com');
  const table = await workTable(after.storage);
  assert.deepEqual(table.nationality, ['NO']);
  assert.equal(table.rows.length, 3);
});

// Why (2 Jan 2027, Server applying's check): with the rows unread only the nationality's zones were left, so "no" and "with a permit" became "yes, freely".
for (const [name, rows] of Object.entries({
  'a zone the nationality does not open': ['Nationality: Norway [per country]', 'United States: no, needs sponsorship [per country]', 'United Kingdom: yes, with a permit [per country]'],
  'a stricter answer for a zone the nationality opens': ['Nationality: Norway', 'EU / EEA + Switzerland: yes, with a permit [per country]', 'Canada: no, needs sponsorship [per country]'],
  'refused in a zone the nationality opens': ['Nationality: Norway', 'EU / EEA + Switzerland: no, needs sponsorship [per country]'],
})) {
  test(`the facts table of a moved Profile, the one our servers get too, is the one from before the move: ${name}`, async () => {
    const lines = ['## 🛂 Work eligibility', ...rows], {storage, fetcher} = inNotion(lines), after = await onThisMac(lines);
    const before = tableOf((await sections.read(storage, fetcher)).eligibility), table = await workTable(after.storage);
    assert.deepEqual(table, before);
    const said = rows.slice(1).map(row => row.replace(/^[^:]*: | \[per country\]$/g, ''));
    for (const status of said) assert.ok(table.rows.some(row => row.status === status), status);
    assert.equal(table.rows.filter(row => row.codes.includes('DE')).length, 1);   // one answer for the zone
    if (rows[1].startsWith('EU')) assert.equal(table.rows.find(row => row.codes.includes('DE')).status, said[0]);
  });
}

test('each block of a moved page has the words Notion shows, whatever characters they hold', () => {
  const page = [...PROFILE, ...ANSWERS, '# not a heading', '- not a list', '> not a quote', '[x] not a box'];
  const text = moved(page), words = md.outline(text).flatMap(item => (item.rows ? item.rows.flatMap(row => row.cells) : [item.text]));
  assert.deepEqual(words, page.flatMap(line => (line.table ? line.table.flat() : [line.replace(/^## /, '')])));
});

test('bold around a fact is not part of it, and a named link gives its address', async () => {
  assert.deepEqual(sections.parseLine('**English**: C1 [language]'), {label: 'English', value: 'C1', kind: 'language'});
  const storage = storageWith({store: 'sqlite'});
  await openStore(storage).page('profile').write('## 📇 Contact details\n- **GitHub**: [my page](https://github.com/alex-example)\n');
  assert.equal((await contact.read(storage)).github, 'https://github.com/alex-example');
});

test('a save over a moved Profile keeps every mark once, and what it writes reads back as typed', async () => {
  const {storage} = await onThisMac(), found = await sections.read(storage);
  await sections.save(storage, 'eligibility', found.eligibility);
  await sections.save(storage, 'languages', found.languages.map(line => (line.label === 'English' ? {...line, value: 'C2'} : line)));
  await contact.save(storage, {...await contact.read(storage), phone: '+47 000 00 000'});
  const again = await sections.read(storage), text = storage.readText('profile.md');
  assert.deepEqual(again.eligibility, found.eligibility);
  assert.equal(again.languages[0].value, 'C2');
  assert.equal((text.match(/Nationality/g) || []).length, 1);
  assert.doesNotMatch(text, /\\\\\[/);   // no escape of an escape
  assert.equal((await contact.read(storage)).email, 'alex_b@example.com');
  const page = openStore(storage).page('answers'), typed = ['a *star* and \\[a\\]', 'see [me](https://example.com) or [x]', '**Bold**: [y] \\* z', 'plain'];
  await page.append(typed);
  assert.deepEqual((await page.blocks()).slice(-typed.length).map(block => block.text), typed);
  const last = (await page.blocks()).at(-4);
  await page.setText(last, 'now *other*');
  assert.equal((await page.blocks()).at(-4).text, 'now *other*');
});

test('a second mark put behind one that was not recognised goes too', () => {
  assert.deepEqual(sections.parseLine('English: C1 [language] [language]'), {label: 'English', value: 'C1', kind: 'language'});
});

test('a work rights copy written while the marks were not read is right again after a start', async () => {
  const {storage} = await onThisMac();
  storage.saveSettings({workRightsMovedAt: '2026-11-12'});
  storage.writeText(FILE, JSON.stringify({work_rights: [], permit_zones: [], unread: [], table: {nationality: [], rows: []}}));
  assert.equal(await refreshRights(storage), true);
  const kept = JSON.parse(storage.readText(FILE));
  assert.deepEqual(kept.table.nationality, ['NO']);
  assert.ok(kept.work_rights.includes('EU'));
  assert.equal(await refreshRights(storage), false);   // right already: nothing is written
});

test('the texts the AI answers from have the words, not the move\'s backslashes or its links', async () => {
  const {storage} = await onThisMac();
  const {profile, answers} = await profileTexts(storage);
  for (const line of PROFILE) assert.ok(profile.includes(line), `${line}\n---\n${profile}`);
  for (const words of ['Title: ❓ (asked by Acme) [pick one: Mr | Mrs]', 'Why us: I like [brackets] and *stars*', 'Driving licence [yes/no]', 'Yes [weekends]']) assert.ok(answers.includes(words), answers);
  assert.match(storage.readText('profile.md'), /\\\[duration\\\]/);   // the stored text itself is unchanged
});

test('a paragraph changed to text that starts like a list, a heading or a table stays a paragraph with those words', () => {
  for (const value of ['- not a list', '* starred', '1. first', '2) second', '# title', '| a | b |', '> said', 'Plain: words [language]', '**Bold** words']) {
    const text = md.setText('old', md.outline('old')[0], value);
    assert.deepEqual(md.outline(text).map(({type, text: words}) => [type, words]), [['paragraph', value]], text);
  }
});

test('a Profile the engine wrote on Windows, with that system\'s line ends, has the same facts, and a save keeps them', async () => {
  const mac = await onThisMac(), windows = await onThisMac();
  for (const file of ['profile.md', 'answers.md']) windows.storage.writeText(file, windows.storage.readText(file).replace(/\n/g, '\r\n'));   // src/stores/sqlite.py Texts.set: os.linesep
  assert.match(windows.storage.readText('profile.md'), /\]\r\n/);
  const all = async ({storage}) => [await sections.read(storage), await contact.read(storage), await workTable(storage), await openStore(storage).page('answers').outline(), await profileTexts(storage)];
  assert.deepEqual(await all(windows), await all(mac));
  for (const {storage} of [mac, windows]) await contact.save(storage, {...await contact.read(storage), phone: '000'});
  assert.deepEqual(await all(windows), await all(mac));
});

test('a linked address after an escaped bracket on the same line is the address', () => {
  assert.equal(textAsWords('- C1 \\[language\\], write to [a@b.c](mailto:a@b.c) or see [my work](https://example.org/w)'), '- C1 [language], write to a@b.c or see [my work](https://example.org/w)');
});
