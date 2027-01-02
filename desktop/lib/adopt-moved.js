// A fresh computer signed in to an account whose data is already on our servers takes that data as its own: it is asked first, then `store` is 'server' as after a move.
// Why (2 Jan 2027): only a move set `store` to 'server', so after a Reset, a lost disk or a new computer no button led back to the data on our servers.
// Invariants: only a computer with nothing of the person's own, no move begun here and none unfinished at the account; anything unread or unsure = nothing changes. Off until the owner approves the words.
// Guard: test/unit/main/adopt-moved.test.js.
import fs from 'node:fs';
import path from 'node:path';
import {ADOPT} from '../renderer/adopt-switch.js';
import {readIn} from './account-carry.js';
import {CONFIG_FILES, withoutNotes} from './config-text.js';
import {filesThatGo} from './data-sorted.js';
import {log as appLog} from './log.js';
import * as pause from './moving-pause.js';
import {REPO} from './pipeline-env.js';
import {signedIn} from './store/device.js';
import {moveCall} from './store/move-calls.js';
import {TEXT_FILES} from './store/text-files.js';
import {consentState} from './store-consent.js';

export {ADOPT};

const TABLES = ['applications', 'matches', 'events', 'interviews', 'insights', 'employers', 'agent_runs'];

/** Whether the database on this computer holds no record. No file: none. Anything that cannot be read: not known, so false. */
function noRecords(file) {
  if (!fs.existsSync(file)) return true;
  const {DatabaseSync} = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(file, {readOnly: true});
  try { return TABLES.every(table => !db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()); } finally { db.close(); }
}

// A settings file still as ensureConfig (lib/pipeline-env.js) wrote it: the app's own, not the person's. Every first start writes these.
function asShipped(storage, name) {
  const file = CONFIG_FILES.find(each => name === `config/${each}`);
  const read = from => JSON.stringify(withoutNotes(JSON.parse(fs.readFileSync(from, 'utf8'))));
  return !!file && read(storage.path(name)) === read(path.join(REPO, 'config', file));
}

/** Whether this computer holds nothing of the person's own that taking the account's data could hide. */
export function untouched(storage) {
  try {
    const settings = storage.settings();
    if (![undefined, 'notion', 'sqlite'].includes(settings.store) || settings.serverMove) return false;
    if (storage.secret('NOTION_TOKEN') || settings.notionIds?.NOTION_PROFILE_PAGE_ID || Object.keys(settings.questionVerdicts || {}).length) return false;
    const {files, unread} = filesThatGo(storage.dir);
    if (files.some(file => !asShipped(storage, file.name)) || unread.length || Object.values(TEXT_FILES).some(name => storage.readText(name)?.trim())) return false;
    // A cache of any account is a leftover that may hold changes not sent yet.
    if (fs.existsSync(path.join(storage.path('data'), 'account'))) return false;
    return noRecords(path.join(storage.path('data'), 'tracker.sqlite'));
  } catch { return false; }
}

/** `ask()` -> whether the person said yes. -> 'adopted' | 'off' | 'kept' (this computer has something, or a move) | 'not moved' | 'declined' | 'changed' (while the question stood). */
export async function adoptMoved(storage, {ask, on = ADOPT.on, call = moveCall, moving = pause.moving, consent = consentState, read = readIn, now = () => new Date(), log = appLog}) {
  if (!on) return 'off';
  const {token, account} = signedIn(storage);
  const free = () => !moving() && untouched(storage) && signedIn(storage).token === token;
  if (!token || !account || !free()) return 'kept';
  // 'moved' alone: 'moving' is a move unfinished on some computer, and no answer is not a yes.
  const moved = async () => { const said = await call(storage, 'state'); return said.ok && said.state === 'moved' ? said : null; };
  if (!await moved()) return 'not moved';
  if (!await ask()) return 'declined';
  const said = await moved();   // the question may have stood for a long time
  if (!said || !free()) return 'changed';
  storage.saveSettings({store: 'server', setupDone: true, afterImport: {mode: false, times: false, servers: true, aiStep: true, signedIn: true}, storeMovedAt: now().toISOString(), serverMove: {id: said.moveId, account, to: 'server', state: 'done'}});
  log('store', 'this computer took the data on our servers');
  await Promise.resolve(consent(storage)).catch(() => {});   // the yes stands at the account; without it here, nothing of this computer's would go up
  await Promise.resolve().then(() => read(storage)).catch(error => log('store', 'the data is read at the next look', {error: String(error?.code || error?.name || 'error')}));
  return 'adopted';
}
