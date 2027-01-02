// What a move brought from Notion under "Notes from Notion" stays on the Profile page and is left out of what the AI or our servers get (lib/notes-aside.js).
// Guard: data — without it other pages' notes are read as the person's own Profile when a form is filled.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {withoutMoveNotes} from '../../../renderer/notes-aside.js';
import {profileWith} from '../../../lib/strategy-keep.js';
import {applyGoal} from '../../../renderer/markdown-edit.js';
import {readProfile} from '../../../renderer/preferences-model.js';
import {itemsOf} from '../../../lib/profile-move.js';
import {profileTexts} from '../../../lib/strategy-settings.js';
import {config} from '../../../lib/hosted-search.js';
import {localEnv} from '../../../lib/server-env.js';
import {pageText} from '../../../lib/notion-read.js';
import {createStorage} from '../../../lib/storage.js';
import {openStore} from '../../../lib/store/index.js';

const PAGE = '# Profile\n- City: Basel\n\n## Notes from Notion\n\n**Acme**\n\nSalary anchor: 150k\n\n### Inside\n\ntext\n\n## Languages\n- English: C1';
const KEPT = '# Profile\n- City: Basel\n\n## Languages\n- English: C1';

test('the text is left out up to the next section, and so are the entries of an outline', () => {
  assert.equal(withoutMoveNotes(PAGE), KEPT);
  const outline = [{type: 'heading_1', text: 'Profile'}, {type: 'heading_2', text: 'Notes from Notion'}, {type: 'heading_3', text: 'Inside'},
    {type: 'bulleted_list_item', id: 'n', text: 'Salary anchor: 150k'}, {type: 'heading_2', text: 'Languages'}, {type: 'bulleted_list_item', id: 'e', text: 'English: C1'}];
  assert.deepEqual(withoutMoveNotes(outline).map(entry => entry.text), ['Profile', 'Languages', 'English: C1']);
  assert.deepEqual(itemsOf(outline, 'profile').map(item => item.label), ['English']);
});

test('what the AI and our servers get of a saved Profile has no notes; the file keeps them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'));
  fs.writeFileSync(path.join(dir, 'profile.md'), PAGE);
  const storage = {settings: () => ({store: 'sqlite'}), readText: name => { try { return fs.readFileSync(path.join(dir, name), 'utf8'); } catch { return ''; } },
    path: name => path.join(dir, name), secret: () => ''};
  assert.equal((await profileTexts(storage)).profile, KEPT);
  assert.equal((await config(storage)).profile, KEPT);
  assert.match(fs.readFileSync(path.join(dir, 'profile.md'), 'utf8'), /150k/);
  fs.rmSync(dir, {recursive: true, force: true});
});

// A move's block is usually LAST on the page: a line added "at the end" must not fall inside it, where the AI would never read it.
const LAST = '# Profile\n- City: Basel\n\n## Notes from Notion\n\n**Acme**\n\nMinimum salary: 150k\n';

test('a line added at the end of the page goes above the block', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'notes-end-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  storage.writeText('profile.md', LAST);
  await openStore(storage).page('profile').append(['Notice: 1 month']);
  assert.equal(storage.readText('profile.md'), '# Profile\n- City: Basel\n- Notice: 1 month\n\n## Notes from Notion\n\n**Acme**\n\nMinimum salary: 150k\n');
});

test('a goal and a preference are never read from, written into or placed inside the block', () => {
  const goal = applyGoal(LAST, 'minimum_salary', '170k');
  assert.match(goal, /Minimum salary: 150k/);
  assert.match(withoutMoveNotes(goal), /Minimum acceptable: 170k/);
  const read = readProfile([{type: 'heading_2', id: 'h', text: 'Notes from Notion'}, {type: 'paragraph', id: 'n', text: 'Minimum salary: 150k'}]);
  assert.deepEqual([read.anchor, Object.values(read.fields).filter(Boolean), read.other], [null, [], []]);
  assert.deepEqual(read.rest.map(entry => entry.heading || entry.text), ['Notes from Notion', 'Minimum salary: 150k'], 'shown to the person, to read and delete');
});

test('rebuilding the strategy keeps the block, last, and takes no contact detail from it', () => {
  const saved = [{type: 'heading_1', text: 'Old'}, {type: 'paragraph', text: 'old words'}, {type: 'heading_2', text: 'Notes from Notion'},
    {type: 'paragraph', text: 'Email: recruiter@example.com'}, {type: 'heading_3', text: 'Inside'}, {type: 'paragraph', text: 'kept'}];
  const next = profileWith(saved, '# New\nnew words', {email: 'me@example.com'});
  assert.match(next, /me@example\.com/);
  assert.doesNotMatch(next, /old words/);
  assert.ok(next.trimEnd().endsWith('## Notes from Notion\nEmail: recruiter@example.com\n\n### Inside\nkept'), next);
});

// Why (2 Jan 2027, Codex on #5651): form filling reads the page as flat text, which has no heading marks, so the block was not found there.
test('the Profile a form is filled from has no moved notes, on this computer and on Notion', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'notes-env-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  await openStore(storage).page('profile').write(PAGE);
  const local = await localEnv(storage).PROFILE_TEXT;
  assert.match(local, /City: Basel[\s\S]*English: C1/);
  assert.doesNotMatch(local, /150k|Acme|Notes from Notion/);

  const block = (type, text) => ({id: text, type, [type]: {rich_text: [{plain_text: text}]}});
  const blocks = [block('paragraph', 'City: Basel'), block('heading_2', 'Notes from Notion'), block('paragraph', 'Salary anchor: 150k'),
    block('heading_2', 'Languages'), block('paragraph', 'English: C1')];
  const fetcher = async () => ({ok: true, status: 200, headers: {get: () => null}, json: async () => ({results: blocks, has_more: false})});
  assert.equal(await pageText('t', 'p', fetcher), 'City: Basel\nLanguages\nEnglish: C1');
  assert.match(await pageText('t', 'p', fetcher, {keepNotes: true}), /150k/);
});
