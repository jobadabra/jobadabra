// Settings → Connect Google (Calendar): runs the engine's one-time browser sign-in (src/sources/google.py auth), its Cancel, and the flow report of how it ended (lib/flow-health.js).
// Why (12 Dec 2026): the handler sat in apply-handlers.js, where no test could press Connect; its result is the window's, unchanged, plus a `code` only the report reads.
// Invariant: the engine's lines decide the code through the fixed list below; a line itself goes to this computer's log and window, never into a report.
// Guard: test/unit/main/google-connect.test.js (also that the engine still says these words).
import {trackFlow} from './flow-health.js';
import {killTree} from './kill-tree.js';

/** What the engine's own sentences mean, first match wins: [words, reason code]. Google's "access_denied" is the person pressing Cancel on Google's page. */
export const ENDINGS = [
  ['no shared Google app at', 'no-app'],
  ['Sign-in did not complete: no answer within', 'timeout'],
  ['Sign-in did not complete: access_denied', 'cancelled'],
  ['Sign-in did not complete: Google did not answer', 'unreachable'],
  ['Sign-in did not complete: ', 'refused'],
  ['Nothing was allowed in the Google sign-in', 'missing'],
  ['Google returned no refresh token', 'token'],
];
const OPENED = 'Opening Google sign-in', STORED = "Stored in this computer's secret store";
/** The reason code of a sign-in that did not end well. "check": it was stored, and the first read after it failed. */
export function endingOf(lines) {
  const said = ENDINGS.find(([words]) => lines.some(line => line.includes(words)));
  return said ? said[1] : lines.some(line => line.includes(STORED)) ? 'check' : 'failed';
}

/**
 * Registers googleConnect and googleConnectCancel. `run(args, onLine, opts)` runs one engine command, `gate()` gives a refusal or null, `dark()` the app's theme,
 * `done({code, lines})` hears a sign-in that was not cancelled, before the window does.
 */
export function registerGoogleConnect({ipcMain, run, gate, dark, done, kill = killTree}) {
  let signIn = null;   // the sign-in waiting for Google's redirect (up to 5 minutes): its child, so Cancel ends exactly this one
  ipcMain.handle('googleConnectCancel', () => { if (signIn) { signIn.cancelled = true; kill(signIn.child); } });
  ipcMain.handle('googleConnect', async (_event, {only} = {}) => {
    const refused = gate();
    if (refused) return refused;
    if (signIn) return {ok: false, error: 'A Google sign-in is already waiting.'};
    const mine = signIn = {child: null, cancelled: false}, part = ['gmail', 'calendar'].includes(only);
    return trackFlow('google', part ? 'reconnect' : 'connect', async attempt => {
      const lines = [];
      const heard = line => {
        lines.push(line);
        if (line.startsWith(OPENED)) attempt.step('consent');
        else if (line.startsWith(STORED)) attempt.step('save');
      };
      attempt.step('browser');
      // The browser's "connected" page follows the app's theme; `only` (gmail|calendar) is a reconnect asking just for the part left unticked.
      const args = ['src.sources.google', 'auth', '--theme', dark() ? 'dark' : 'light', ...(part ? ['--only', only] : [])];
      let code;
      try { ({code} = await run(args, heard, {onChild: child => { mine.child = child; }})); }
      finally { signIn = null; }
      if (mine.cancelled) return {ok: false, cancelled: true, code: 'cancelled', error: 'Sign-in cancelled.'};
      done({code, lines});
      return code === 0 ? {ok: true} : {ok: false, code: endingOf(lines), error: lines.filter(line => !/^Opening|^https?:/.test(line)).slice(-1)[0] || 'Sign-in did not complete'};
    });
  });
}
