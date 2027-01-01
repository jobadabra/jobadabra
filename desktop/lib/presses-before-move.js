// What the person pressed on their iPhone is written here before their data moves (Phone app and the Coordinator, 1 Jan 2027: a Save our site had taken and this computer had not would be lost without a word).
// Invariants: the presses are collected before the pause, as writing one is an engine run and the pause holds those; the move does not commit while one waits, cannot be opened, or nobody can say.
// One that reaches our site after the last look is collected after the move and written to the new home (lib/phone-link.js sync). Guard: test/unit/main/presses-before-move.test.js.
const TRIES = 3;

/** For where no iPhone can be connected. */
export const noPhones = {collect: async () => {}, uncollected: async () => ({left: 0, unread: 0})};

const asked = phones => phones.uncollected().catch(() => null);   // the sealed file cannot be opened: not known either

/** Every press is written here. -> true, or false: the move has to stop. */
export async function collected(phones) {
  for (let at = 0; at < TRIES; at++) {
    const now = await asked(phones);
    if (!now || now.unread) return false;
    if (!now.left) return true;
    await phones.collect().catch(() => {});
  }
  const last = await asked(phones);
  return !!last && !last.unread && last.left === 0;
}

/** In the pause, after the last comparison -> 'none', 'some' (collect, and compare again) or 'unknown'. */
export async function stillWaiting(phones) {
  const now = await asked(phones);
  return now ? (now.left ? 'some' : 'none') : 'unknown';
}
