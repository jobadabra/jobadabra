// Guard: data. With the data on our servers nothing in the app or its engine reaches Notion, and the texts are the account's (lib/storage.js secret, lib/pipeline-env.js, lib/store/text-files.js savedText).
// Why (Scout feed coverage, 1 Jan 2027): a search read the old settings page in Notion over the newer settings, and the Profile was read from a file the move had left empty.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {claudeReady} from '../../../lib/apply.js';
import {setGoal} from '../../../lib/goals.js';
import {config} from '../../../lib/hosted-search.js';
import {notionChanges} from '../../../lib/notion-after-move.js';
import {connected, notionInUse, tracking} from '../../../lib/notion-gate.js';
import {pipelineEnv} from '../../../lib/pipeline-env.js';
import {createStorage} from '../../../lib/storage.js';
import {addStore, openStore} from '../../../lib/store/index.js';
import * as server from '../../../lib/store/server.js';
import {keepInAccount, profileTexts} from '../../../lib/strategy-settings.js';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url)), LIB = path.join(REPO, 'desktop/lib');
/** A computer after the move: its key and its page ids are still there, as the move leaves them. */
function moved() {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-moved-')), {encrypt: v => v, decrypt: v => v});
  for (const [name, value] of [['NOTION_TOKEN', 'ntn_made_up'], ['JOBADABRA_DEVICE_TOKEN', 'DT1.a.b'], ['JOBADABRA_DEVICE_ACCOUNT', 'acc_one']]) storage.setSecret(name, value);
  storage.saveSettings({store: 'server', setupDone: true, notionIds: {NOTION_PROFILE_PAGE_ID: 'page-profile', NOTION_ANSWERS_PAGE_ID: 'page-answers', NOTION_SEARCH_SETTINGS_PAGE: 'page-search'}});
  const texts = path.join(server.cacheFolder(storage, 'acc_one'), 'texts');
  fs.mkdirSync(texts, {recursive: true});
  fs.writeFileSync(path.join(texts, 'profile.md'), 'Made-up carpenter, ten years.\n'); fs.writeFileSync(path.join(texts, 'answers.md'), 'Made-up answers.\n');
  fs.writeFileSync(storage.path('profile.md'), 'a stub left in the folder');
  return {storage, text: name => fs.readFileSync(path.join(texts, `${name}.md`), 'utf8')};
}

test('the key is not given out, and no run of the engine gets it, a page of Notion or a text from the folder', () => {
  const {storage} = moved(), env = pipelineEnv(storage, {});
  assert.deepEqual([storage.secret('NOTION_TOKEN'), connected(storage), notionInUse(storage), tracking(storage)], ['', false, false, true]);
  assert.deepEqual(Object.keys(env).filter(name => name.startsWith('NOTION_') || /^JOBADABRA_(PROFILE|ANSWERS|KNOWLEDGE)_FILE$/.test(name)), []);
  assert.equal(env.JOBADABRA_STORE, 'server');
  assert.deepEqual([storage.keptNotionKey(), storage.secretsPresent().NOTION_TOKEN], ['ntn_made_up', true], 'it stays for the way back and the daily look');
  storage.saveSettings({store: 'sqlite'});
  assert.equal(storage.secret('NOTION_TOKEN'), 'ntn_made_up');
});

// The third: the one read after a move's switch for what was sent from Notion meanwhile (lib/notion-sent-look.js); it ends for good once it answered.
test('the kept key is asked for in three places only, and no other request to Notion leaves the engine\'s one client', () => {
  const files = fs.readdirSync(LIB, {recursive: true}).filter(name => name.endsWith('.js')), using = files.filter(name => fs.readFileSync(path.join(LIB, name), 'utf8').includes('keptNotionKey'));
  assert.deepEqual(using.map(name => name.replaceAll('\\', '/')).sort(), ['notion-after-move.js', 'notion-sent-look.js', 'storage.js', 'system-handlers.js']);
  const engine = fs.readdirSync(path.join(REPO, 'src'), {recursive: true}).filter(name => name.endsWith('.py') && /https:\/\/api\.notion\.com/.test(fs.readFileSync(path.join(REPO, 'src', name), 'utf8')));
  assert.deepEqual(engine.map(name => name.replaceAll('\\', '/')), ['notion/client.py']);
});

test('the engine refuses a request to Notion on a moved account, also with a key found elsewhere', () => {
  const code = 'from src.notion.client import Tracker\ndef opener(*a, **k): print("ASKED")\ntry: Tracker("ntn_made_up", opener=opener)._request("GET", "pages/x")\nexcept Exception as e: print(type(e).__name__)';
  const python = process.env.JOBADABRA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const said = spawnSync(python, ['-c', code], {cwd: REPO, encoding: 'utf8', env: {...process.env, JOBADABRA_STORE: 'server', JOBADABRA_NO_DOTENV: '1'}});
  assert.equal(said.stdout.trim(), 'NotTheHome', said.stderr);
});

test('the Profile and answers are the account\'s where they are read, and go there where they are changed', async () => {
  const {storage, text} = moved(), texts = path.join(server.cacheFolder(storage, 'acc_one'), 'texts');
  const call = async (_storage, entity, method, {name, markdown}) => { assert.deepEqual([entity, method], ['texts', 'set']); fs.writeFileSync(path.join(texts, `${name}.md`), markdown); };
  addStore({NAME: server.NAME, open: each => server.open(each, {call, account: 'acc_one'})});
  try {
    assert.deepEqual(await profileTexts(storage), {profile: 'Made-up carpenter, ten years.\n', answers: 'Made-up answers.\n'});
    assert.equal((await config(storage)).profile, 'Made-up carpenter, ten years.\n');
    await setGoal(storage, 'minimum_salary', '90 000');
    assert.match(text('profile'), /Made-up carpenter[\s\S]*90 000/);
    const draft = {search: null, preferences: null, contact: {}, profile_markdown: 'A new profile', answers_markdown: 'New answers'};
    const backup = await keepInAccount(storage, draft, ['profile'], openStore(storage));
    assert.deepEqual([text('profile').trim(), text('answers')], ['A new profile', 'Made-up answers.\n']);
    assert.match(fs.readFileSync(path.join(backup, 'profile.md'), 'utf8'), /90 000/);
    assert.equal(storage.readText('profile.md'), 'a stub left in the folder');
  } finally { addStore(server); }
});

test('Apply with Claude asks for no Notion, and the daily look alone carries the key', async () => {
  const {storage} = moved(), runs = [];
  assert.deepEqual(claudeReady(storage, () => '/made/up/claude', 'darwin'), {ok: true});
  storage.saveSettings({serverMove: {id: 'm', to: 'server', state: 'done'}});
  storage.writeText('data/notion-at-the-move.json', '{}');
  await notionChanges(storage, {run: async (_storage, args, _line, env) => { runs.push([args[0], env.JOBADABRA_STORE, env.NOTION_TOKEN, env.NOTION_PROFILE_PAGE_ID]); return {code: 0, stdout: '{"changed": 0}'}; }});
  assert.deepEqual(runs, [['src.stores.move_since', 'notion', 'ntn_made_up', 'page-profile']]);
});
