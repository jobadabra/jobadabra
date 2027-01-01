// Guard: data. On a moved account nothing sends the person's AI to Notion, and what leaves in a report is checked against the Profile the account holds.
// Why (Scout feed coverage, 1 Jan 2027): the session's instructions still said to pull the kit from Notion, and the report's scrubbing read only the app's own files. Made-up data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {prompt} from '../../../lib/claude-session.js';
import {appProfileTexts, checkedProfileTexts, ownerValuesOf} from '../../../lib/owner-values.js';
import {notionLeftBehind} from '../../../lib/reset.js';
import {cacheFolder} from '../../../lib/store/text-files.js';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jp-old-places-'));
const write = (folder, name, text) => { fs.mkdirSync(path.dirname(path.join(folder, name)), {recursive: true}); fs.writeFileSync(path.join(folder, name), text); };
const FORBID = /My data is in the Jobadabra app\. Never use Notion.*?the answers\. /;

test('the finished instructions for a moved account name no Notion step, id or link', () => {
  const moved = prompt('https://jobs.example.test/1', {auditFile: '/tmp/audit.json', inApp: true});
  assert.match(moved, FORBID);
  assert.doesNotMatch(moved.replace(FORBID, ''), /notion|collection:\/\/|[0-9a-f]{32}/i);
  assert.match(moved, /take the drafted kit from the --context call below/);
  assert.match(prompt('https://jobs.example.test/1', {auditFile: '/tmp/audit.json'}), /pull the drafted kit from Notion Applications/);
});

test('details that exist only in the account are known to the report\'s check', () => {
  const folder = temp(), storage = {path: name => path.join(folder, name)};
  write(folder, 'settings.json', JSON.stringify({store: 'server'}));
  write(folder, 'profile.md', 'Email: old.address@example.test\n');
  write(cacheFolder(storage, 'acc_one'), 'texts/profile.md', 'Email: new.address@example.test\nPhone: +41 79 000 11 22\nStreet: Made Up Lane\n');
  const known = ownerValuesOf(checkedProfileTexts([folder]));
  assert.deepEqual(['old.address@example.test', 'new.address@example.test', '41790001122', 'made up lane'].map(value => known.get(value)), ['email', 'email', 'phone', 'location']);
});

test('with the account\'s Profile not there to check against, the check refuses rather than passes', () => {
  const folder = temp(), storage = {path: name => path.join(folder, name)};
  write(folder, 'settings.json', JSON.stringify({store: 'server'}));
  assert.throws(() => checkedProfileTexts([folder]));
  write(cacheFolder(storage, 'acc_one'), 'texts/answers.md', '');
  fs.mkdirSync(path.join(cacheFolder(storage, 'acc_one'), 'texts', 'profile.md'));   // there, and not readable as a file
  assert.throws(() => checkedProfileTexts([folder]));
  assert.throws(() => appProfileTexts([folder]));
  assert.deepEqual(checkedProfileTexts([temp()]).join('').trim(), '', 'a computer that never had the account has nothing to check against, as before');
});

test('an export of a moved account asks for no Notion', () => {
  for (const [store, asks] of [[undefined, true], ['notion', true], ['server', false], ['sqlite', false]]) {
    const folder = temp();
    write(folder, 'settings.json', JSON.stringify({store, notionIds: {NOTION_PROFILE_PAGE_ID: 'page'}}));
    assert.equal(notionLeftBehind(folder), asks, String(store));
  }
});
