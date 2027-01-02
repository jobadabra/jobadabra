// The account's database on our servers, desktop side: the texts are Markdown files in the account's own cache (the engine's src/stores/server.py keeps
// it: same folder), read from there at once and offline; every change goes through the engine, which sends it or queues it. Runs and records: engine calls, as for This Mac.
// Spec: ~/Documents/jobadabra/ONE-DATABASE.md piece 2. Adds itself to lib/store/index.js when loaded (lib/server-move.js loads it at every start), chosen only by a finished move (lib/server-move.js).
// Guarded by desktop/test/unit/main/store-contract.test.js and desktop/test/unit/main/store-server.test.js.
import fs from 'node:fs';
import path from 'node:path';
import * as engine from './engine.js';
import {addStore} from './index.js';
import {pageOver, profilePage, runsThrough} from './sqlite.js';
import {cacheFolder} from './text-files.js';

export {cacheFolder};

export const NAME = 'server';
export const CAPS = new Set();
export const LABEL = 'Jobadabra';
const SENT = ['profile', 'answers', 'knowledge'];   // src/stores/base.py TEXTS; the portrait is worked out on each computer and stays there

// The last change of each file, so that the next waits for it: two quick edits of one page would else both read the old text, and one would be lost.
const turns = new Map();
const inTurn = file => work => {
  const done = (turns.get(file) || Promise.resolve()).then(work);
  turns.set(file, done.catch(() => {}));
  return done;
};

/**
 * The account's store for the window: {name, label, caps, page(name), runs, link, textLink}. `account` names the cache (the signed-in account), `call` is the
 * engine. A page reads its file in the cache ('' when there is none; another read failure throws) and writes by `texts.set`; a refused call throws.
 */
export function open(storage, {call = engine.call, account = storage.secret('JOBADABRA_DEVICE_ACCOUNT')} = {}) {
  const page = (name, view) => {
    if (name === 'portrait') return pageOver(() => storage.readText('portrait.md'), markdown => storage.writeText('portrait.md', markdown));
    if (!SENT.includes(name)) throw new Error(`No text called ${name}`);
    const file = path.join(cacheFolder(storage, account), 'texts', `${name}.md`);
    const read = () => { try { return fs.readFileSync(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return ''; throw error; } };
    const save = markdown => call(storage, 'texts', 'set', {name, markdown});
    return name === 'profile' ? profilePage(read, save, inTurn(file), view) : pageOver(read, save, inTurn(file));
  };
  return {name: NAME, label: LABEL, caps: CAPS, page, runs: runsThrough(storage, call), link: () => null, textLink: () => null};
}
addStore({NAME, open});
