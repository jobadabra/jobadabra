// The one gate for a move's notes: the store's Profile page reads without the block, and no save through it can touch the block (lib/store/sqlite.js).
// Guard: data — without it a recruiter's e-mail reads as the person's contact, and a saved section is written into, or deletes, the moved notes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as contact from '../../../lib/contact.js';
import * as sections from '../../../lib/profile-sections.js';
import {createStorage} from '../../../lib/storage.js';
import {openStore} from '../../../lib/store/index.js';
import {profileWith} from '../../../lib/strategy-keep.js';
import {keepLocally} from '../../../lib/strategy-settings.js';

const BLOCK = ['## Notes from Notion', '', '**Acme**', '', '### Contact', '', '- Email: recruiter@example.com', '- Phone: +41 00 000 00 00', '',
  '### Languages', '', '- French: C2', '', '### Work eligibility', '', '- Switzerland: Allowed', '', '### Experience', '', '- Recruiter at Acme', ''].join('\n');
const PAGE = `# Profile\n- City: Basel\n\n## Contact details\n- Email: me@example.org\n\n${BLOCK}`;

const made = async text => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'notes-gate-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  storage.writeText('profile.md', text);
  return {storage, page: openStore(storage).page('profile'), file: () => storage.readText('profile.md')};
};

test('no reader of the page sees inside the block: text, outline, blocks, contact, sections', async () => {
  const {storage, page} = await made(PAGE);
  const seen = JSON.stringify([await page.text(), await page.outline(), await page.blocks(), await contact.read(storage), await sections.read(storage)]);
  assert.doesNotMatch(seen, /recruiter@|\+41 00|French|Switzerland|Recruiter at|Notes from Notion/);
  assert.match(seen, /me@example\.org/);
});

test('Windows line endings: the block is still left out', async () => {
  const {page} = await made(PAGE.replace(/\n/g, '\r\n'));
  assert.doesNotMatch(await page.text(), /recruiter@|French/);
});

test('no save through the page writes into the block or removes from it, wherever it stands', async () => {
  for (const text of [PAGE, `# Profile\n\n${BLOCK}\n## Languages\n- German: B1\n`]) {
    const {storage, page, file} = await made(text);
    await contact.save(storage, {email: 'new@example.org', phone: '+41 11 111 11 11'});
    await sections.save(storage, 'languages', [{label: 'English', value: 'C1'}]);
    await page.append(['Notice: 1 month']);
    await page.appendHeading('Strengths');
    for (const block of (await page.blocks()).filter(each => each.text.startsWith('City:'))) await page.remove(block);
    await page.write('# Rebuilt\nnew words');
    assert.ok(file().includes(BLOCK.trimEnd()), file());
    assert.equal(file().split('## Notes from Notion').length, 2, 'the block once');
    assert.doesNotMatch(await page.text(), /French: C2|recruiter@/);
    assert.match(await page.text(), /new words/);
  }
});

test('a section saved lands where it is read', async () => {
  const {storage, page} = await made(PAGE);
  await sections.save(storage, 'languages', [{label: 'English', value: 'C1'}]);
  assert.match(await page.text(), /English: C1/);
});

test('a strategy accepted on this computer keeps the block', async () => {
  const {storage, file} = await made(PAGE);
  keepLocally(storage, {profile_markdown: '# New\nnew words', answers_markdown: '', contact: {}, search: {}, preferences: {}}, ['profile']);
  assert.ok(file().includes(BLOCK.trimEnd()), file());
  assert.match(file(), /new words/);
});

test('a rebuild of a page that still holds the block takes nothing out of it', () => {
  const saved = [{type: 'heading_2', text: 'Notes from Notion'}, {type: 'heading_3', text: 'Languages'}, {type: 'bulleted_list_item', text: 'French: C2'}];
  const next = profileWith(saved, '# New\nnew words', {});
  assert.ok(next.trimEnd().endsWith('## Notes from Notion\n\n### Languages\n- French: C2'), next);
});

// The whole text, block included, is read only by these: a copy, a backup, a move, or a reader that leaves the block out itself. A new one must be added here on purpose.
test('only the listed files read the whole Profile', () => {
  const root = path.join(import.meta.dirname, '../../../..');
  const found = (folder, ext, call) => fs.readdirSync(path.join(root, folder), {recursive: true}).filter(name => name.endsWith(ext))
    .filter(name => call.test(fs.readFileSync(path.join(root, folder, name), 'utf8'))).map(name => `${folder}/${name.replaceAll('\\', '/')}`).sort();
  assert.deepEqual(found('desktop/lib', '.js', /savedText\(storage, (name|'profile')\)|(readText|read)\('profile\.md'\)|\['profile\.md', 'answers\.md'\]\.map/), [
    'desktop/lib/goals.js', 'desktop/lib/hosted-search.js', 'desktop/lib/migrate.js', 'desktop/lib/owner-values.js', 'desktop/lib/profile-move.js', 'desktop/lib/reset.js', 'desktop/lib/store-handlers.js',
    'desktop/lib/store/text-files.js', 'desktop/lib/strategy-settings.js',
    'desktop/lib/text-outline-handlers.js']);   // the person's own Delete of the block: it saves the page without it (pages/moved-notes.js)
  assert.deepEqual(found('src', '.py', /texts\.get\(('profile'|name)\)/), ['src/doctor.py', 'src/stores/copy.py', 'src/stores/move.py']);
});

// Why (2 Jan 2027, Scout on #5651): a second move from a page that already had the heading makes two blocks; only the first was left out, and any save deleted the second.
test('two blocks, with a section between or side by side: neither is read, and a save keeps both', async () => {
  const other = '## Notes from Notion\n\n**Beta**\n\n- Email: second@example.com\n';
  for (const text of [`# Profile\n\n${BLOCK}\n## Languages\n- German: B1\n\n${other}`, `# Profile\n\n${BLOCK}\n${other}`]) {
    const {storage, page, file} = await made(text);
    assert.doesNotMatch(JSON.stringify([await page.text(), await page.blocks(), await contact.read(storage)]), /recruiter@|second@|Beta|French/);
    await contact.save(storage, {email: 'new@example.org'});
    await page.append(['Notice: 1 month']);
    assert.ok(file().includes(BLOCK.trimEnd()) && file().includes(other.trimEnd()), file());
    assert.equal(file().split('## Notes from Notion').length, 3, 'both, once each');
    assert.match(await page.text(), /new@example\.org[\s\S]*Notice: 1 month|Notice: 1 month[\s\S]*new@example\.org/);
  }
});

// The screen that shows the person their own page ({whole: true}, Profile → Your details "Notes from Notion"): they can read and delete their words.
test('the person reads and deletes the moved notes on their own screen; a line added there is not lost inside them', async () => {
  const {storage, page, file} = await made(PAGE);
  const own = openStore(storage).page('profile', {whole: true});
  const line = (await own.outline()).find(block => block.text === 'Email: recruiter@example.com');
  await own.remove(line, {ifUnchanged: true});
  await own.append(['Notice: 1 month']);
  assert.doesNotMatch(file(), /recruiter@/);
  assert.match(file(), /French: C2/);
  assert.match(await page.text(), /Notice: 1 month/);
});
