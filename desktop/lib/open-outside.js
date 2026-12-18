// Opens an address outside the app (the person's browser, a settings page, Notion) without ever leaving a rejected promise behind: the one door to shell.openExternal.
// Why (Sentry JOBADABRA-APP-6P, 0.9.63 on Windows: "crash: Failed to open: The system cannot find the file specified. (0x2)"): shell.openExternal rejects when Windows finds no
// program for the address, and an address with no scheme ("www.example.com/job", "", "about:blank") is handed to Windows as a file path, which fails with exactly 0x2. Most callers
// fired it without awaiting it, so the rejection was unhandled and reported as a crash of the main process, and the person's click did nothing with no word. Now an address with
// no scheme but a host gets https://, one that can never open is refused before the shell, and a failure is logged (scheme and host only) instead of thrown.
// Guard: test/unit/main/open-outside.test.js (also: no shell.openExternal outside this file).
import {log as appLog} from './log.js';

const SCHEME = /^([a-z][a-z0-9+.-]+):/i;   // two letters at least: "C:\\…" is a Windows drive, a file path, never a scheme
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#]|$)/i;   // a bare host: a dot between names, an optional port, then a path or the end
const NEVER = new Set(['file', 'javascript', 'data', 'about', 'blob', 'vbscript']);   // a file opens with shell.openPath; the rest are not places

/** Pure: the address to hand the shell, or '' when it can never open. A bare host ("www.example.com/x") gets https://. */
export function outsideAddress(url) {
  const text = String(url ?? '').trim();
  if (HOST.test(text)) return `https://${text}`;   // "jobs.example.com:8080/x" is a host and a port, not a scheme
  const scheme = SCHEME.exec(text)?.[1]?.toLowerCase();
  if (scheme) return NEVER.has(scheme) ? '' : text;
  return '';   // no scheme and no host: a path ("C:\\…", "jobs/1") or nothing
}
// What the log may say about an address: its scheme and host, never its path or query (they can hold a name or a token).
const placeOf = url => { const text = String(url ?? '').trim(); try { const address = new URL(text); return `${address.protocol}${address.host ? `//${address.host}` : ''}`; } catch { return text ? 'unreadable' : 'empty'; } };

/** Opens `url` with `shell` (Electron's, or a test's); rejects with plain words when it cannot open. For callers that await it and say the failure themselves. */
export async function openOrThrow(shell, url) {
  const address = outsideAddress(url);
  if (!address) throw new Error('This address cannot be opened.');
  await shell.openExternal(address);
}

/** Opens `url` with `shell`; never rejects. -> true when it opened, false (logged) when it could not. `log(area, message, fields)`: the app log by default. */
export function openOutside(shell, url, log = appLog) {
  return openOrThrow(shell, url).then(() => true, error => {
    log('window', 'an address could not be opened', {place: placeOf(url), error: String(error?.message || error).slice(0, 120)});
    return false;
  });
}
