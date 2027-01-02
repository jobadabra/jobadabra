// The files the store on this Mac keeps the person's texts in, in the app's folder, and the account's copy of them (no import of the app's own: lib/pipeline-env.js and the
// store both read it, and a cycle through the engine call must not see it uninitialised).
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const TEXT_FILES = {profile: 'profile.md', answers: 'answers.md', knowledge: 'knowledge.md', portrait: 'portrait.md'};

/** The account's cache, as src/stores/server.py cache_env: data/account/<first 16 of SHA-256 of the account>. */
export const cacheFolder = (storage, account = '') => path.join(storage.path('data'), 'account', createHash('sha256').update(account).digest('hex').slice(0, 16));

/** The files the account holds of a moved computer, as last carried (lib/store/carry.js); {} before a move or with no record. */
export function accountHeld(storage) {
  if (storage.settings?.().store !== 'server') return {};   // a screen test hands a storage of paths only
  try { return JSON.parse(fs.readFileSync(path.join(cacheFolder(storage, storage.secret('JOBADABRA_DEVICE_ACCOUNT')), 'carried.json'), 'utf8')).files || {}; } catch { return {}; }
}
const sameLines = text => text.replace(/\r\n/g, '\n');   // the engine writes this system's line ends, \r\n on Windows

/** A saved text ('profile' | 'answers' | 'knowledge') as this computer holds it: the account's copy once the data is on our servers, else the app folder's file; '' when there is none. Not for a Notion store. */
export function savedText(storage, name) {
  if (storage.settings().store !== 'server') return sameLines(storage.readText(TEXT_FILES[name]) || '');
  try { return sameLines(fs.readFileSync(path.join(cacheFolder(storage, storage.secret('JOBADABRA_DEVICE_ACCOUNT')), 'texts', `${name}.md`), 'utf8')); } catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}
