// A journey scenario of Always on, loaded by unit/main/journeys.test.js (which sits at the 500-line limit): a person moves to Notion, and our servers still get their profile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

// 14 Dec 2026 (run_961e8ac0): the move removed this computer's profile.md, the next start sent an empty profile, and the search added 390 jobs and scored none.
test('scenario: the profile moves to Notion and its copy here is removed: the next start still sends it to our servers', async () => {
  const {pushConfig} = await import('../lib/hosted-search.js');
  const {dropLocalCopies} = await import('../lib/strategy-settings.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-notion-always-on-')), sent = [];
  const settings = {hostedSearch: {on: true}}, secrets = {ANTHROPIC_API_KEY: 'JPF1.install-0001.tok'};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch), secret: name => secrets[name] || '', path: name => path.join(dir, name)};
  const fetcher = async (url, init = {}) => {
    if (new URL(url).pathname.startsWith('/v1/')) return Response.json({results: [{id: 'b1', type: 'paragraph', paragraph: {rich_text: [{plain_text: 'A nurse in Geneva'}]}}], has_more: false});
    sent.push(JSON.parse(init.body).profile);
    return Response.json({ok: true});
  };
  fs.writeFileSync(path.join(dir, 'profile.md'), 'A nurse in Geneva');
  await pushConfig(storage, {fetcher});   // before Notion: this computer's file
  Object.assign(settings, {notionIds: {NOTION_PROFILE_PAGE_ID: 'page-1'}});
  secrets.NOTION_TOKEN = 'ntn_test';
  dropLocalCopies(storage);
  assert.equal(fs.existsSync(path.join(dir, 'profile.md')), false);
  await pushConfig(storage, {fetcher});
  assert.deepEqual(sent, ['A nurse in Geneva', 'A nurse in Geneva']);
});

// 23 Dec 2026: the site had kept a trial's daily limit instead of the chosen hours, and the app never sent them again.
test('scenario: hours sent before an update reach our servers once more at the next start, then no more', async () => {
  const {pushSchedule} = await import('../lib/hosted-search.js');
  const settings = {schedule: {search: 4}, hostedSearch: {on: true, hoursSent: 4}}, sent = [];
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch), secret: name => (name === 'ANTHROPIC_API_KEY' ? 'JPF1.install-0001.tok' : ''), path: name => name};
  const fetcher = async (url, init) => { sent.push(JSON.parse(init.body).freqHours); return Response.json({ok: true, state: 'on', freqHours: 4}); };
  await pushSchedule(storage, {fetcher});
  await pushSchedule(storage, {fetcher});
  assert.deepEqual(sent, [4]);
});
