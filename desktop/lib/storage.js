// Everything the app keeps lives in the user's own folder (~/Library/Application Support/Jobadabra):
//   settings.json   choices that aren't secret (models, setup progress, Notion page ids)
//   secrets.json    API keys and tokens, each encrypted with a key held in the macOS Keychain
//   config/         the pipeline's search.json, preferences.json, sources.json, scout_seeds.json
//   profile.md, answers.md, cv.pdf, data/jobs.sqlite
import fs from 'node:fs';
import path from 'node:path';
import {twinSecret} from './twin.js';
import {writePrivate} from './private-file.js';
import {log} from './log.js';

// Which AI the settings pick, as one fixed word (never a key). Every change of it is logged below: on 8 Dec 2026 the owner's app moved to Built-in AI and no line said when or by whom (14 Dec).
const aiOf = settings => (settings.aiFree || settings.aiTrial ? 'built-in' : settings.aiEngine || 'none');

// Why (#3122, 3 Nov 2026, owner; list trimmed 11 Nov 2026 when Adzuna and Jooble were deleted; Gemini's and OpenRouter's keys added 14 Dec 2026, this computer's own `DEVICE_SECRET` 24 Dec 2026, lib/device-secret.js): JOBADABRA_REPO_TRIAL_KEY is the repo key (JPT1.…) that GitHub's Always on sends instead of the Free AI key. It is written by
// ensureRepoKey() and read by payload() through the constant REPO_KEY (lib/ai-free.js, lib/github.js), so a text search for the literal name finds only this line.
export const SECRET_NAMES = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'NOTION_TOKEN', 'TELEGRAM_BOT_TOKEN', 'SERPAPI_API_KEY', 'BRAVE_SEARCH_API_KEY', 'EXTENSION_TOKEN', 'GITHUB_TOKEN', 'REPORT_TOKEN', 'CLOUDFLARE_API_TOKEN', 'JOBADABRA_TRIAL_KEY', 'JOBADABRA_REPO_TRIAL_KEY', 'DEVICE_SECRET',
  'DESKTOP_AI_TOKEN_HASH', 'ANTHROPIC_OWN_KEY', 'DESKTOP_AI_PAIR',
  'JOBADABRA_DEVICE_TOKEN', 'JOBADABRA_DEVICE_ACCOUNT'];   // lib/store/device.js: this computer's sign-in to the account's database   // ANTHROPIC_OWN_KEY: the person's key while Free AI holds the slot (lib/ai-free.js OWN_KEY); DESKTOP_AI_*: lib/desktop-ai-pairing.js (the hash of the paired token and of a one-time code; never a token)

export function createStorage(dir, crypto) {
  fs.mkdirSync(dir, {recursive: true});
  const file = name => path.join(dir, name);
  const readJson = (name, fallback) => {
    try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; }
  };
  const writeJson = (name, value) => writePrivate(file(name), JSON.stringify(value, null, 2) + '\n');
  // A secret this computer can no longer decrypt (6 Oct 2026: on Windows the app was killed soon after saving a key, Chromium's key file was never written,
  // and every start threw on decrypt: the window never appeared). It counts as missing, so the app opens and asks for it again; main.js logs which.
  const unreadable = new Set();
  const open = (name, sealed) => {
    try { const value = crypto.decrypt(sealed); unreadable.delete(name); return value; } catch { unreadable.add(name); return ''; }
  };

  function held(name) {
    const twin = twinSecret(name);   // a twin's Notion token comes from its environment, never the cloned folder (lib/twin.js)
    if (twin !== null) return twin;
    const sealed = readJson('secrets.json', {})[name];
    return sealed ? open(name, sealed) : '';
  }
  return {
    dir,
    path: file,
    // Seals a short-lived sign-in kept beside the secrets (lib/kept-forms.js's cookies) with the same Keychain-held key; unseal throws when this computer cannot open it.
    seal: value => crypto.encrypt(value),
    unseal: sealed => crypto.decrypt(sealed),
    // Whether a sealed value is worth anything outside this computer: an export leaves every one out where it is not (lib/reset.js). Unknown counts as no.
    sealIsReal: () => { try { return crypto.real?.() === true; } catch { return false; } },
    settings: () => readJson('settings.json', {}),
    saveSettings: patch => {
      const before = readJson('settings.json', {}), next = {...before, ...patch};
      writeJson('settings.json', next);
      if (aiOf(before) !== aiOf(next)) log('ai', 'the AI changed', {from: aiOf(before), to: aiOf(next)});
      return next;
    },
    setSecret(name, value) {
      if (!SECRET_NAMES.includes(name)) throw new Error(`Unknown secret ${name}`);
      const all = readJson('secrets.json', {});
      if (value) all[name] = crypto.encrypt(value); else delete all[name];
      writeJson('secrets.json', all);
      unreadable.delete(name);
    },
    // A sealed value this computer cannot open, copied beside its name before the app writes over it (lib/ai-free.js renew); the first one kept stays.
    keepUnopened(name) {
      const all = readJson('secrets.json', {}), aside = `__unopened_${name}`;   // '__' entries are not secrets: no reader or Keychain move touches them
      if (all[name] && !all[aside] && !open(name, all[name])) writeJson('secrets.json', {...all, [aside]: all[name]});
    },
    // Why (Scout feed coverage, 1 Jan 2027): after the move to our servers a search still read the search settings in Notion and wrote them over the newer ones. Some thirty places take this key, so the one
    // that gives it out says no: with the data on our servers nothing reaches Notion. Only the daily look whether Notion still changes, the look after a move for what was sent meanwhile (notion-sent-look.js), and an export with the keys, ask for it by `keptNotionKey`.
    secret(name) { return name === 'NOTION_TOKEN' && readJson('settings.json', {}).store === 'server' ? '' : held(name); },
    keptNotionKey: () => held('NOTION_TOKEN'),
    // Which secrets are set and usable, for the UI; never the values. One that cannot be decrypted shows as not set.
    secretsPresent: () => { const all = readJson('secrets.json', {}); return Object.fromEntries(SECRET_NAMES.map(name => [name, !!all[name] && !!open(name, all[name])])); },
    unreadableSecrets: () => [...unreadable],
    readText: name => { try { return fs.readFileSync(file(name), 'utf8'); } catch { return ''; } },
    writeText: (name, text) => {
      fs.mkdirSync(path.dirname(file(name)), {recursive: true});
      writePrivate(file(name), text);
    },
  };
}

// Electron's safeStorage wraps a key kept in the macOS Keychain; tests pass a stand-in.
export function safeStorageCrypto(safeStorage, platform = process.platform) {
  return {
    // Linux without a keyring: Electron seals with one password everybody knows ('basic_text'), or does not know yet what it seals with.
    real: () => safeStorage.isEncryptionAvailable() && (platform !== 'linux' || !['basic_text', 'unknown', undefined].includes(safeStorage.getSelectedStorageBackend?.())),
    encrypt: value => safeStorage.encryptString(value).toString('base64'),
    decrypt: sealed => safeStorage.decryptString(Buffer.from(sealed, 'base64')),
  };
}
