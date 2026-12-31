// Finds the Claude Code program on this computer: the chosen file, PATH, the Windows registry's PATH and the installers' folders (lib/apply.js re-exports it).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {registryPathDirs} from '../win-path.js';
import {chosenFile} from '../cli-files.js';

// Where the Claude Code installer and Homebrew put `claude`: an app opened from the Finder has no shell PATH.
// On Windows: claude.exe (native installer, ~/.local/bin) or claude.cmd (npm, %APPDATA%\npm).
export function claudeSearchDirs(env = process.env, platform = process.platform, registry = registryPathDirs) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const home = platform === 'win32' ? env.USERPROFILE || os.homedir() : env.HOME || os.homedir();   // HOME from env so a test can give a computer its own home
  // The registry's PATH too (lib/win-path.js): a Claude Code installed after this app started is on it, not on process.env.PATH.
  return [...String(env.PATH || '').split(platform === 'win32' ? ';' : ':').filter(Boolean), ...(env === process.env ? registry({env, platform}) : []),
    p.join(home, '.local', 'bin'), p.join(home, '.claude', 'local'),
    ...(platform === 'win32' ? [env.APPDATA && p.join(env.APPDATA, 'npm')].filter(Boolean) : ['/opt/homebrew/bin', '/usr/local/bin'])];
}
// The Claude app's own folders (Windows): a claude.exe there is the chat app, not Claude Code (it would open a window); never taken for it.
const CHAT_APP = /[\\/](?:AnthropicClaude|WindowsApps)[\\/]/i;
// The file the person chose comes first (lib/cli-files.js), then PATH and the installers' folders. '' when none exists.
export function claudeBinary(env = process.env, exists = fs.existsSync, platform = process.platform, registry = registryPathDirs, chosen = chosenFile('claude')) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const names = platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  if (chosen && exists(chosen)) return chosen;
  // names outer: a real .exe in any folder before an npm .cmd (Why, 3 Dec 2026: a reinstall with the official line must win over an older npm shim earlier on PATH).
  const dirs = claudeSearchDirs(env, platform, registry);
  return names.flatMap(name => dirs.map(dir => p.join(dir, name))).find(file => exists(file) && !CHAT_APP.test(file)) || '';
}
