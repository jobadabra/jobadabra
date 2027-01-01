// The pause while the person's data moves to another home (lib/home-move.js): an engine run asked for meanwhile waits, and starts on the home that is in use afterwards.
// Invariants: the pause is in memory only, so closing the app ends it; whoever starts it ends it in a `finally`, so a failed move does too; the move's own run passes (`ofTheMove`).
// Why a pause: something saved on the old home after the last comparison read it would stay behind there. Guard: test/unit/main/home-move.test.js.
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

/** For a change written straight to the old home, past the engine: refused while the data moves, never left behind in silence. */
export function refuseWrite() {
  if (pause) throw Object.assign(new Error('Your data is moving.'), {moving: true});
}
