// Guard: data — a real Electron and the real `security` tool move the saved keys to "Jobadabra Safe Storage". Without it the unit test's fake can be wrong about Electron: from 3 Nov to 21 Dec 2026 it took
// the item's name at the first seal and the account without " Key", every test passed, and no Mac was ever moved. Only on a CI Mac, in a keychain file made for this run (.github/workflows/keychain-mac.yml).
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {DATA_NAME, LEGACY_NAME} from '../../lib/app-identity.js';
import {FALSE_RECORD, itemOf, osKey, sealV10} from '../../lib/keychain-migration.js';

const {env} = process, LIMIT_MS = 60000, PASSWORD = 'bWFkZS11cC1wYXNzd29yZA==', OLD = itemOf(LEGACY_NAME), NEW = itemOf(DATA_NAME);
const throwaway = process.platform === 'darwin' && env.GITHUB_ACTIONS === 'true' && env.JOBADABRA_THROWAWAY_KEYCHAIN === '1' && !!env.RUNNER_TEMP;
const options = {skip: throwaway ? false : 'no throwaway keychain here', timeout: 4 * LIMIT_MS};
const TOKENS = {NOTION_TOKEN: 'ntn_made_up', ANTHROPIC_API_KEY: 'sk-ant-made-up'};
const security = (...args) => execFileSync('security', args, {encoding: 'utf8', timeout: 10000});
const paths = text => text.split('\n').map(line => line.trim().replace(/^"|"$/g, '')).filter(Boolean);

let file, was;
before(() => {
  if (!throwaway) return;
  file = path.join(env.RUNNER_TEMP, `jobadabra-name-${process.pid}.keychain-db`);
  was = {used: paths(security('default-keychain', '-d', 'user')), search: paths(security('list-keychains', '-d', 'user'))};
  security('create-keychain', '-p', 'throwaway', file); security('unlock-keychain', '-p', 'throwaway', file);
  security('list-keychains', '-d', 'user', '-s', file); security('default-keychain', '-d', 'user', '-s', file);
});
after(() => {
  if (!was) return;
  security('list-keychains', '-d', 'user', '-s', ...was.search);
  if (was.used[0]) security('default-keychain', '-d', 'user', '-s', was.used[0]);
  security('delete-keychain', file);
});

// One start; a macOS question nobody can answer ends it at the limit, with a sentence, never a hang.
async function start(more) {
  const {ELECTRON_RUN_AS_NODE: _, NODE_TEST_CONTEXT: __, ...clean} = env, electron = createRequire(import.meta.url)('electron');
  const child = spawn(electron, [fileURLToPath(new URL('./keychain-name-main.js', import.meta.url))], {env: {...clean, KEYCHAIN_TEST_DIR: env.RUNNER_TEMP, ...more}, timeout: LIMIT_MS, killSignal: 'SIGKILL'});
  let out = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { out += data; });
  await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
  const said = /START (\{.*\})/.exec(out);
  assert.ok(said, `no answer within ${LIMIT_MS / 1000} s (a macOS question?): ${out.slice(-800)}`);
  return JSON.parse(said[1]);
}

test('Electron takes the item\'s name while the main script loads, with the account "<name> Key"; a rename at ready is too late', options, async () => {
  assert.deepEqual(await start({KEYCHAIN_TEST_NAMES: 'Probe Old,Probe New'}), {atLoad: ['Probe Old Key'], atReady: []});
});

for (const [title, account, record] of [
  ['the item as Electron makes it', `${LEGACY_NAME} Key`, {}],
  ['a newer install, whose file has the false record', `${LEGACY_NAME} Key`, {[FALSE_RECORD]: NEW}],
  ['an item of an older Electron, with the plain account', LEGACY_NAME, {}],
]) {
  test(`the saved keys move to the new item and open at the next start too: ${title}`, options, async t => {
    const dir = fs.mkdtempSync(path.join(env.RUNNER_TEMP, 'name-')), folder = path.join(dir, DATA_NAME), key = osKey(PASSWORD);
    security('add-generic-password', '-A', '-s', OLD, '-a', account, '-w', PASSWORD, file);   // -A: `security` may read it without a question, as after a person's yes
    // Why (21 Dec 2026): cleanup of a throwaway keychain that may hold no such item (a failed first start); it says so in the test's own output.
    t.after(() => { for (const [service, name] of [[OLD, account], [NEW, `${DATA_NAME} Key`]]) { try { security('delete-generic-password', '-s', service, '-a', name, file); } catch (error) { t.diagnostic(`cleanup: ${service} (${name}) was not there: ${error.status}`); } } });
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'secrets.json'), JSON.stringify({...record, ...Object.fromEntries(Object.entries(TOKENS).map(([name, value]) => [name, sealV10(value, key)]))}));
    const first = await start({KEYCHAIN_TEST_DIR: dir});
    assert.deepEqual(first.tokens, TOKENS, first.lines?.join('\n'));
    assert.deepEqual([first.old, first.current], [[account], [`${DATA_NAME} Key`]], 'the old item is untouched, the new one is Electron\'s');
    assert.match(first.lines.join('\n'), /Keychain: moved: 2 of 2/);
    const second = await start({KEYCHAIN_TEST_DIR: dir});
    assert.deepEqual(second.tokens, TOKENS);
    assert.match(second.lines.join('\n'), /Keychain: confirmed: 2/);
  });
}
