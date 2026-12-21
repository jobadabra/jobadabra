// The Electron side of keychain-name.test.js: one start of the app's identity code on a throwaway keychain, with made-up tokens. Never on a person's Mac.
import {app, safeStorage} from 'electron';
import {spawnSync} from 'node:child_process';
import {DATA_NAME, keepLegacyIdentity, LEGACY_NAME} from '../../lib/app-identity.js';
import {createStorage, safeStorageCrypto} from '../../lib/storage.js';

const {KEYCHAIN_TEST_DIR: dir, KEYCHAIN_TEST_NAMES: names, JOBADABRA_THROWAWAY_KEYCHAIN: throwaway, GITHUB_ACTIONS: runner} = process.env;
if (throwaway !== '1' || runner !== 'true' || !dir) { console.error('a throwaway keychain only'); process.exit(3); }
const say = value => { process.stdout.write(`START ${JSON.stringify(value)}\n`); app.exit(0); };
// Attributes only: which account the item has.
const accounts = name => [`${name} Key`, name].filter(account => spawnSync('security', ['find-generic-password', '-s', `${name} Safe Storage`, '-a', account], {stdio: 'ignore'}).status === 0);

if (names) {   // Electron alone: one name while this file loads, another at ready
  const [atLoad, atReady] = names.split(',');
  app.setName(atLoad);
  app.whenReady().then(() => { app.setName(atReady); safeStorage.encryptString('made-up'); say({atLoad: accounts(atLoad), atReady: accounts(atReady)}); });
} else {
  const lines = [];
  app.setPath('appData', dir);
  const {sealer, chooseName, ready} = keepLegacyIdentity({app, safeStorage, log: text => lines.push(text), restart: args => say({again: args, lines})});
  chooseName();
  ready.then(() => {
    const storage = createStorage(app.getPath('userData'), safeStorageCrypto(sealer));
    say({tokens: Object.fromEntries(['NOTION_TOKEN', 'ANTHROPIC_API_KEY'].map(name => [name, storage.secret(name)])), old: accounts(LEGACY_NAME), current: accounts(DATA_NAME), lines});
  });
}
