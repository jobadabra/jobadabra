// The pause while the person's data moves to another home (lib/home-move.js): an engine run asked for meanwhile waits, and starts on the home that is in use afterwards.
// Invariants: the pause is in memory only, so closing the app ends it; whoever starts it ends it in a `finally`, so a failed move does too; the move's own run passes (`ofTheMove`).
// Why a pause: something saved on the old home after the last comparison read it would stay behind there. Guard: test/unit/main/home-move.test.js.
import {log as appLog} from './log.js';

let pause = null;

/** Whether data is moving right now. */
export const moving = () => !!pause;

/** Starts the pause. -> end(). One at a time. */
export function begin() {
  if (pause) throw new Error('already moving');
  let end;
  const over = new Promise(done => { end = done; });
  pause = {over};
  return () => { pause = null; end(); };
}

/** Resolves when no data is moving. */
export const over = async () => { while (pause) await pause.over; };

let gone = () => false;
/** `moved()` -> whether the person's data is on our servers now: from then on nothing is written to Notion (lib/move-data-handlers.js hands it in). */
export const movedWhen = moved => { gone = moved; };

/** For a change written straight to the old home, past the engine: refused while the data moves and after it left, never left behind in silence. */
export function refuseWrite() {
  if (gone()) {
    appLog('store', 'write to Notion refused: the data is on our servers', {});   // about Notion
    throw Object.assign(new Error('Your data is on our servers, so nothing is written to Notion.'), {moved: true});   // about Notion
  }
  if (pause) throw Object.assign(new Error('Your data is moving.'), {moving: true});
}
