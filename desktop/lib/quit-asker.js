// Who asked the app to quit, for the one log line the quit guard writes (lib/lifecycle.js beforeQuit): the menu or ⌘Q, an update, a restart. A quit none of them asked
// came from outside the app (the Dock, a signal, another program, the system). Why (17 Dec 2026, coordinator 27): the owner's app quit mid-batch on 16 Dec and nothing said who asked.
let asker = '';
/** Notes who asks the quit that follows: 'menu' | 'update' | 'restart'. */
export const askedBy = who => { asker = String(who || ''); };
/** Who asked the quit under way, once ('' when none of ours did); the next quit starts unnamed. */
export function takeAsker() { const who = asker; asker = ''; return who; }
