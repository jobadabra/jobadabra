// Accepting a rebuilt strategy keeps what the person saved, on this Mac's files and in Notion, through the window's own save (lib/strategy-draft-handlers.js saveStrategy, lib/strategy-keep.js).
// Why (20 Dec 2026): the draft was written over both pages: "Notice period: 3 months" became ❓, and the phone number and the work permit were gone. Made-up data; Notion is test/fake-notion.js, one page each.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import * as pipeline from '../../../lib/pipeline.js';
import {createStorage} from '../../../lib/storage.js';
import {answerEdits, markdownOf, profileWith} from '../../../lib/strategy-keep.js';
import {registerStrategyDraftHandlers} from '../../../lib/strategy-draft-handlers.js';
import {outline} from '../../../lib/store/markdown-page.js';
import {fakeNotion} from '../../fake-notion.js';

const PROFILE = ['## Targets', 'Roles: SRE', '## 📇 Contact details', 'Email: sam@example.com', 'Phone: 000 000', '## 🛂 Work eligibility', 'Swiss work permit: C permit', '## 🗣️ Languages', 'German: B2',
  '## Application form answers — voluntary demographic surveys', 'Pronouns: they'];
const ANSWERS = ['## Common questions', {table: [['Question', 'Answer'], ['Notice period', '3 months'], ['Willing to relocate', '❓']]}, 'Willing to travel: Up to 20 %', '## Cover letter style', 'Keep it short and plain.'];
const DRAFT = {search: {}, preferences: {}, contact: {email: 'old@example.com', phone: '111', location: 'Zurich'},
  profile_markdown: '## Targets\n- Roles: SRE, Platform\n\n## 🛂 Work eligibility\n- Swiss work permit: ❓\n\n## Strengths\n- Kubernetes',
  answers_markdown: '## Common questions\n| Question | Answer |\n|---|---|\n| Notice period | ❓ |\n| Willing to relocate | Yes |\n| Public official | No |\n| Pronouns | ❓ |\n\n## Cover letter style\n- Tone: formal\n\n## Links\n- Portfolio: me.example'};
const PARTS = ['profile', 'answers'];

const markdown = rows => rows.map(row => (row.table ? [row.table[0], row.table[0].map(() => '---'), ...row.table.slice(1)].map(cells => `| ${cells.join(' | ')} |`).join('\n') : row.startsWith('#') ? row : `- ${row}`)).join('\n');
const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; });

function appWith(store) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-keep-')), {encrypt: value => value, decrypt: value => value});
  pipeline.ensureConfig(storage);
  storage.saveSettings({store, setupDone: true, notionIds: {NOTION_PROFILE_PAGE_ID: 'profile', NOTION_ANSWERS_PAGE_ID: 'answers'}});
  const handlers = new Map(), notion = {profile: fakeNotion(PROFILE, {prefix: 'p-'}), answers: fakeNotion(ANSWERS, {prefix: 'a-'}), copy: fakeNotion([], {prefix: 'c-'})}, writes = [];
  if (store === 'notion') storage.setSecret('NOTION_TOKEN', 'secret');
  else { storage.writeText('profile.md', markdown(PROFILE)); storage.writeText('answers.md', markdown(ANSWERS)); }
  const state = {refuse: ''};
  globalThis.fetch = async (url, init = {}) => {
    if (!String(url).startsWith('https://api.notion.com/v1/')) throw new Error('no network in this test');
    const route = String(url).replace('https://api.notion.com/v1/', ''), page = /^(blocks|pages)\/(profile|p-)/.test(route) ? 'profile' : /^(blocks|pages)\/(answers|a-)/.test(route) ? 'answers' : 'copy';
    if (init.method !== 'GET') writes.push(page);
    if (state.refuse === page && init.method === 'GET') return {ok: false, status: 404, headers: new Map(), json: async () => ({message: 'Could not find block'}), text: async () => ''};
    if (page === 'copy' && init.method === 'PATCH') return {ok: true, json: async () => ({results: []})};   // the snapshot beside the Profile: its content is notion-read.js's own test
    return notion[page].fetcher(String(url), init);
  };
  registerStrategyDraftHandlers({DEMO: false, here: '', ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, storage, syncCv() {}, toWindow() {}, trackSetup() {}});
  const texts = async name => (store === 'notion' ? notion[name].texts().join('\n') : storage.readText(`${name}.md`));
  return {storage, state, writes, texts, call: (name, ...args) => handlers.get(name)({}, ...args)};
}

for (const store of ['sqlite', 'notion']) {
  test(`${store}: an accepted rebuild keeps every saved answer and detail, and only adds the draft's own, marked new`, {timeout: 60000}, async () => {
    const app = appWith(store), result = await app.call('saveStrategy', DRAFT, PARTS);
    assert.equal(result.ok, true, result.error);
    const answers = await app.texts('answers'), profile = await app.texts('profile');
    for (const line of [/\| Notice period \| 3 months \|/, /Willing to travel: Up to 20 %/, /Keep it short and plain\./]) assert.match(answers, line);
    assert.match(answers, /\| Willing to relocate \| Yes \(new\) \|/, 'an open question takes the draft\'s answer');
    assert.match(answers, /Public official: No \(new\)/, 'a declaration the draft wrote is no statement of the person');
    assert.match(answers, /## Links\n(- )?Portfolio: me\.example \(new\)/);
    assert.doesNotMatch(answers, /Pronouns|Tone/, 'no new ❓, nothing beside the person\'s own letter style');
    for (const line of [/Email: sam@example\.com/, /Phone: 000 000/, /Location: Zurich/, /Swiss work permit: C permit/, /German: B2/, /Pronouns: they/, /Roles: SRE, Platform/, /Kubernetes/]) assert.match(profile, line);
    assert.doesNotMatch(profile, /old@example|111|permit: ❓/);
    assert.equal(profile.match(/Work eligibility/g).length, 1);
  });

  test(`${store}: accepting the same draft again changes nothing`, {timeout: 60000}, async () => {
    const app = appWith(store);
    assert.equal((await app.call('saveStrategy', DRAFT, PARTS)).ok, true);
    const once = [await app.texts('answers'), await app.texts('profile')];
    assert.equal((await app.call('saveStrategy', DRAFT, PARTS)).ok, true);
    assert.deepEqual([await app.texts('answers'), await app.texts('profile')], once);
  });

  test(`${store}: a saved page that cannot be read stops the save before anything is written, and says so`, {timeout: 60000}, async () => {
    const app = appWith(store), before = [await app.texts('answers'), await app.texts('profile')];
    if (store === 'notion') app.state.refuse = 'answers';
    else { fs.rmSync(app.storage.path('answers.md')); fs.mkdirSync(app.storage.path('answers.md')); }   // a folder in its place: there, and not readable as a file, on every system
    const result = await app.call('saveStrategy', DRAFT, ['search', 'filters', ...PARTS]);
    assert.deepEqual([result.ok, result.error], [false, 'Your saved answers could not be read, so nothing was changed. Try again in a moment.']);
    assert.deepEqual(app.writes, []);
    assert.equal(await app.texts('profile'), before[1]);
    if (store === 'notion') assert.equal(await app.texts('answers'), before[0]);
    const impact = await app.call('rebuildImpact', DRAFT);
    assert.equal(impact.ok, false);
  });
}

test('the saved files are copied to the backup folder before a rebuild changes them, also when only the answers are accepted', async () => {
  for (const parts of [PARTS, ['answers']]) {
    const app = appWith('sqlite'), before = app.storage.readText('answers.md');
    assert.equal((await app.call('saveStrategy', DRAFT, parts)).ok, true);
    assert.notEqual(app.storage.readText('answers.md'), before);
    const root = app.storage.path('backup'), [copy] = fs.readdirSync(root).filter(name => name.startsWith('strategy-'));
    assert.equal(fs.readFileSync(path.join(root, copy, 'answers.md'), 'utf8'), before);
    assert.equal(fs.existsSync(path.join(root, copy, 'profile.md')), parts.includes('profile'));
  }
});

test('an unset contact row is replaced by the CV\'s value, so the reader finds it; a saved one stays', () => {
  const text = profileWith(outline('## 📇 Contact details\n- Phone: ❓\n- **Email**: sam@example.com\n- LinkedIn: ❓'), '## Targets', {phone: '111', email: 'old@example.com'});
  assert.match(text, /- Phone: 111/);
  assert.doesNotMatch(text, /Phone: ❓|old@example/);
  assert.match(text, /- LinkedIn: ❓/, 'nothing to fill it with: left as it was');
});

test('the first setup still writes the draft as it is', async () => {
  const app = appWith('sqlite');
  app.storage.saveSettings({setupDone: false});
  assert.equal((await app.call('saveStrategy', DRAFT, null)).ok, true);
  assert.equal(app.storage.readText('answers.md'), DRAFT.answers_markdown);
  assert.match(app.storage.readText('profile.md'), /Email: old@example\.com/);
});

test('a page edited while the save runs keeps the edit: only the line that was read is filled', async () => {
  const items = outline('- Relocate: ❓\n');
  const [edit] = answerEdits(items, '- Relocate: Yes');
  assert.deepEqual([edit.was, edit.value], ['Relocate: ❓', 'Relocate: Yes (new)']);
});

test('an older Profile with "Contact" and "Links" keeps their values when a Contact details section is added', () => {
  const saved = outline('# Contact\n- Name: Sam Doe\n- Phone: 000\n\n# Links\n- LinkedIn: in/sam\n\n# Summary\n- old');
  const text = profileWith(saved, '# Summary\n- new', {first_name: 'Samuel', email: 'sam@example.com', phone: '111'});
  assert.match(text, /## 📇 Contact details\n- Full name: Sam Doe\n- Email: sam@example\.com\n- Phone: 000\n- LinkedIn: in\/sam/);
  assert.doesNotMatch(text, /Samuel|111|- old/);
});

test('a page read as blocks and written back as Markdown reads the same', () => {
  const text = '# A\n- one: 1\n\n| Q | A |\n| --- | --- |\n| x \\| y | 2 |\n\n## B\nplain\n1. first';
  const shape = items => JSON.stringify(items, (name, value) => (name === 'id' ? undefined : value));
  assert.equal(shape(outline(markdownOf(outline(text)))), shape(outline(text)));
});

test('an empty saved section takes the draft\'s answers under its heading (#5014)', () => {
  const edits = answerEdits(outline('## Common questions\n\n## Links\n- Portfolio: example.test\n'), '## Common questions\n- Notice period: 3 months');
  assert.equal(edits.length, 1);
  assert.match(JSON.stringify(edits[0].lines), /Notice period: 3 months/);
});
