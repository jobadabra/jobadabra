// The person's own PATH, which a running app lacks. Windows: the PATH an installer just changed (a running app keeps the PATH it started with), read again from the registry.
// Mac: an app opened from Finder or the Dock gets launchd's short PATH, never the one the person's shell builds (nvm, fnm, volta, asdf, a custom npm prefix), read from their login shell.
import {execFile} from 'node:child_process';

const KEYS = [['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'Path'], ['HKCU\\Environment', 'Path']];

// "    Path    REG_EXPAND_SZ    C:\a;%USERPROFILE%\b" -> "C:\a;C:\Users\me\b"
export function parseRegPath(stdout, env = process.env) {
  const line = String(stdout || '').split(/\r?\n/).find(row => /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+/i.test(row));
  if (!line) return '';
  const value = line.replace(/^\s*Path\s+REG_(?:EXPAND_)?SZ\s+/i, '').trim();
  return value.replace(/%([^%]+)%/g, (whole, name) => env[Object.keys(env).find(key => key.toLowerCase() === name.toLowerCase())] ?? whole);
}

const MARK = '__JOBADABRA_PATH__';
/** Takes a login shell's whole output; returns the PATH printed between the two marks, absolute folders only, ':'-joined; '' when the marks are missing (a failed or silent shell). The person's startup files may print their own lines around it. */
export function parseShellPath(stdout) {
  const parts = String(stdout || '').split(MARK);
  return parts.length >= 3 ? parts.at(-2).split(':').filter(dir => dir.startsWith('/')).join(':') : '';
}

// Why (3 Dec 2026, a clean Mac runner, ai-setup-real.yml run 47119489476): a Claude Code or Codex installed with npm under a Node version manager said "not on this computer".
// The chooser looks every 3 s while a CLI is missing: a login shell is started at most once a minute.
// Both families are checked at once: the second waits for the same look, never gets '' while the first runs (3 Dec 2026, a clean Mac: Codex "not on this computer" beside Claude Code found).
let shellLookAt = -Infinity;
let shellLook = Promise.resolve('');
function macShellPath(env, run, now) {
  if (now - shellLookAt >= 60000) { shellLookAt = now; shellLook = shellPath(env, run); }
  return shellLook;
}
/** Takes the environment the shell starts with (SHELL, HOME, PATH) and a test seam for execFile; returns the PATH the person's login shell builds, or '' when it fails or takes over 5 s. ${PATH} braced: "$PATH__MARK" is one empty variable (3 Dec 2026). */
export function shellPath(env, run = execFile, {limitMs = 5500} = {}) {
  const shell = String(env.SHELL || '').startsWith('/') ? env.SHELL : '/bin/zsh';
  return new Promise(resolve => {
    // Our own timer (Gitar on #4486): an interactive shell ignores SIGTERM, and a program its startup files launched may hold the pipe open, so the callback may never come.
    const timer = setTimeout(() => resolve(''), limitMs);
    try {
      const child = run(shell, ['-ilc', `printf '%s' "${MARK}\${PATH}${MARK}"`], {timeout: 5000, killSignal: 'SIGKILL', env}, (error, out) => { clearTimeout(timer); resolve(parseShellPath(out)); });
      child?.stdin?.end?.();   // a startup prompt reading input ends at once
    } catch { clearTimeout(timer); resolve(''); }   // Why: a shell that failed or hung adds nothing; the finders' own folders still apply
  });
}

// Adds to env.PATH the folders the person's PATH has and it lacks (never removes one). Returns true when it added any. Windows: the registry; Mac: the login shell (at most once a minute).
export async function refreshPath({env = process.env, platform = process.platform, run = execFile, now = Date.now()} = {}) {
  if (platform === 'darwin') return addDirs(env, (await macShellPath(env, run, now)).split(':'), ':', dir => dir);
  if (platform !== 'win32') return false;
  const found = [];
  for (const [key, name] of KEYS) {
    const stdout = await new Promise(resolve => {
      try { run('reg', ['query', key, '/v', name], {timeout: 5000, windowsHide: true}, (error, out) => resolve(error ? '' : out)); } catch { resolve(''); }
    });
    found.push(...parseRegPath(stdout, env).split(';').filter(Boolean));
  }
  return addDirs(env, found, ';', dir => dir.toLowerCase());
}

// Appends the folders env.PATH lacks, after the ones it has (the app's own order wins). Windows compares folders case-blind.
function addDirs(env, found, separator, key) {
  const have = new Set(String(env.PATH || '').split(separator).map(key));
  const added = [...new Set(found.filter(Boolean))].filter(dir => !have.has(key(dir)));
  if (added.length) env.PATH = [env.PATH, ...added].filter(Boolean).join(separator);
  return added.length > 0;
}
