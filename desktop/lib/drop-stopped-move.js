// A move to our servers that stopped while copying leaves the account marked "moving", and our site then refuses every delete: before one, the half copy there is dropped. Everything is still on this computer
// (the move never switched it). Why (Phone app and Automation alerts, 2 Jan 2027): with no consent, offline or a file too big the move stayed half done and Always on could not be turned off. Guard: test/unit/main/drop-stopped-move.test.js.
import fs from 'node:fs';
import {FOLDER, oneAtATime} from './home-move.js';
import {log as appLog} from './log.js';
import {note, sameAccount, standing, tied, whereIs} from './server-move.js';
import {moveCall} from './store/move-calls.js';

/** The move to our servers that stopped while copying on this computer, or null. Once a commit was sent it is not one. */
export const stopped = storage => {
  const move = standing(storage);
  return move?.state === 'copying' && move.to === 'server' && storage.settings().store !== 'server' && sameAccount(storage) ? move : null;
};

/** -> null (go on) or the answer to give instead, when our site could not be told to drop it. A move still running is waited for first. */
export async function dropStoppedMove(storage, {call = moveCall, log = appLog} = {}) {
  if (!stopped(storage)) return null;
  await oneAtATime(async () => {
    const move = stopped(storage);
    if (!move) return;
    const said = await tied(call)(storage, 'drop', {moveId: move.id, lost: true});   // `lost`: after a new sign-in this is another device to the account
    if (!said.ok && (said.status !== 409 || await whereIs(call, storage, move.id) !== 'gone')) return;
    note(storage, undefined);
    fs.rmSync(storage.path(FOLDER), {recursive: true, force: true});   // the half copy made here; Notion still has everything
    log('store', 'the half move to the account was dropped', {});
  }, 'drop');
  return stopped(storage) ? {ok: false, stored: true, keptThere: 'moving'} : null;
}
