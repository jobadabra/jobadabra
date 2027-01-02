// A settings file the account holds and this computer lost is fetched back before an edit builds on it: never saved over from nothing.
// Why (2 Jan 2027): a missing search.json read as {} made the saved file hold only the edit, and carrying sent it over the account's roles and places.
import fs from 'node:fs';
import * as pause from '../moving-pause.js';
import {carry} from './carry.js';
import {signedIn} from './device.js';
import * as engine from './engine.js';
import {accountHeld, cacheFolder} from './text-files.js';

// The sentence the app already says when our servers cannot be reached (i18n/catalogs/pages/restore.js).
const OFFLINE = 'We could not reach our servers. Nothing changed. Check your connection and try again.';
const EDITED = ['config/search.json', 'config/preferences.json'];

/** Called before a save reads those files. Does nothing unless one the account holds is missing; throws when it cannot be brought back. Nothing is carried while a move is on. `call`, `moving`: for a test. */
export async function bringLostSettings(storage, {call = engine.call, moving = pause.moving} = {}) {
  const lost = () => EDITED.some(name => accountHeld(storage)[name] && !fs.existsSync(storage.path(name)));
  if (!lost()) return;
  await carry(storage, {call, cache: cacheFolder(storage, signedIn(storage).account), boards: async () => undefined, moving});
  if (lost()) throw new Error(OFFLINE);
}
