// What a move brought from Notion under "Notes from Notion" stays on the Profile page and is left out of what the AI or our servers get (lib/notes-aside.js).
// Guard: data — without it other pages' notes are read as the person's own Profile when a form is filled.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {withoutMoveNotes} from '../../../lib/notes-aside.js';
import {itemsOf} from '../../../lib/profile-move.js';
import {profileTexts} from '../../../lib/strategy-settings.js';
import {config} from '../../../lib/hosted-search.js';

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
