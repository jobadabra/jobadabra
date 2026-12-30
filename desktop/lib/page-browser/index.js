// The app's side of the page browser: one job's page held off-screen by a second process of this app, with our extension and no control connection (spec 2026-12-23-check-from-the-phone-design.md, 1/4).
// Used by lib/own-browser-jobs.js for a job held at a robot check (3/4, `site`: a real site); every other application still uses lib/background-browser.js.
// Guards: test/unit/main/page-browser.test.js, integration/app/page-browser.test.js.
import {spawn as spawnProcess} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {FLAG, FOLDER} from './flag.js';
import {copyWithAbilities} from './extension.js';
import {guarded} from '../real-world.js';
import {ROOT} from '../root.js';

export const START_MS = 60000, ANSWER_MS = 30000;
const END_MS = 5000;   // hang guards, not speed limits: it starts in about 1 s, and took over 20 s on a Mac with 90-190 programs waiting for the processor (23 Dec 2026)
// What the second process gets of this one's environment: the system's own names, never a key or a setting of the app.
// Never ELECTRON_DISABLE_SANDBOX: this process holds a website, and without the sandbox the engine does not load our worker's channel either (measured on macOS and Linux, 23 Dec 2026).
const KEPT = ['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'SystemDrive', 'windir', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR',
  'DBUS_SESSION_BUS_ADDRESS'];

/** Pure: the environment of the second process: only the names in KEPT. */
export const cleanEnv = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([name]) => KEPT.some(kept => kept.toLowerCase() === name.toLowerCase())));

/** Pure: how the second process is started: a source checkout names the app's folder, a packaged app knows its own; `switches`: practiceSwitches's, before the app's own flags. */
export const command = ({execPath, packaged, desktop, folder, switches = []}) => [execPath, [...switches, ...(packaged ? [] : [desktop]), FLAG, `${FOLDER}${folder}`]];

const PRACTICE_SWITCH = /^(--host-resolver-rules=.+|--ignore-certificate-errors)$/;
/**
 * Pure: the practice app's host map for this browser too (practice/launch.mjs, through the e2e harness's JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS), so it reaches the practice server and no other address.
 * Only in a source checkout started by the harness (JOBADABRA_E2E=1); a packaged app never takes it, whatever its environment says. Guard: test/guards/safety/practice-isolation.test.js.
 */
export function practiceSwitches({env = process.env, packaged = false} = {}) {
  if (packaged || env.JOBADABRA_E2E !== '1') return [];
  try { const list = JSON.parse(env.JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS || '[]'); return Array.isArray(list) ? list.filter(arg => typeof arg === 'string' && PRACTICE_SWITCH.test(arg)) : []; } catch { return []; }
}

/**
 * One page browser. `folder`: its own folder, never the app's (profile and extension copy live there). `extensionFrom`: the extension to copy.
 * open({url, port, token, live}) starts it and opens the job's page -> what state() gives. state() -> {url, userAgent, pid, page, worker, refused}. close() ends it -> true once it is gone.
 * live (off unless asked): cdp is then the page's live view, shaped as the session ready-fill/live.mjs takes: send(method, params) for the calls of live-calls.js, on/off(event, fn) for its events.
 * Invariant: one page per process; a second open() is refused, so no job ever shares a process with another.
 */
export function createPageBrowser({folder, execPath = process.execPath, packaged = false, desktop = path.join(ROOT, 'desktop'), extensionFrom = path.join(ROOT, 'extension'), log = () => {},
  spawn = guarded(spawnProcess, 'start the page browser')}) {
  let child = null, next = 0, came = '';   // came: how far the opening came, said when it hangs
  const waiting = new Map(), heard = new Map();   // heard: the live view's event -> its listeners
  const settle = (id, error, value) => { const one = waiting.get(id); if (!one) return; waiting.delete(id); clearTimeout(one.timer); if (error) one.no(new Error(error)); else one.yes(value); };
  const wait = (id, ms, what) => new Promise((yes, no) => { waiting.set(id, {yes, no, timer: setTimeout(() => settle(id, `The page browser did not answer: ${what}. It came to: ${came || 'nothing yet'}.`), ms)}); });
  const ask = (what, value, ms = ANSWER_MS) => {
    if (!child?.connected) return Promise.reject(new Error('The page browser is not running.'));
    const id = ++next, answer = wait(id, ms, what);
    child.send({id, what, value}, error => { if (error) settle(id, 'The page browser is not running.'); });
    return answer;
  };
  const ended = why => { child = null; for (const id of [...waiting.keys()]) settle(id, why); };

  async function open({url, port, token, live = false, site = false}) {
    if (child) throw new Error('This page browser already holds a page.');
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    const extension = await copyWithAbilities({port, from: extensionFrom, into: path.join(folder, 'extension')});
    const [file, args] = command({execPath, packaged, desktop, folder, switches: practiceSwitches({packaged})});
    const mine = child = spawn(file, args, {env: cleanEnv(), stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true});
    let said = '';
    mine.stderr?.on('data', data => { said = (said + data).slice(-2000); });
    const started = wait('started', START_MS, 'start');
    mine.on('message', message => { if (message?.event) { for (const fn of heard.get(message.event) || []) fn(message.params); return; } if (message?.note) { if (message.facts?.step) came = `${message.facts.step} (${message.facts.ms} ms)`; log(message.note, message.facts || {}); } else settle(message?.id, message?.error, message?.value); });
    mine.on('error', () => ended('The page browser could not start.'));
    mine.on('exit', code => { if (child === mine) { log('the page browser ended', {code, said: code ? said.trim().slice(-300) : ''}); ended('The page browser ended.'); } });
    try {
      await started;
      return await ask('open', {url, extension, settings: {workerUrl: `http://127.0.0.1:${port}`, token}, live: live === true, site: site === true}, START_MS);
    } catch (error) { await close(); throw error; }
  }
  async function close() {
    const mine = child;
    if (!mine || mine.exitCode !== null || mine.signalCode !== null) return true;
    const gone = new Promise(resolve => mine.once('exit', () => resolve(true)));
    const timer = setTimeout(() => mine.kill('SIGKILL'), END_MS);
    if (mine.connected) mine.disconnect(); else mine.kill();   // process.js ends itself when this side lets go, so it also ends with the app
    await gone;
    clearTimeout(timer);
    return true;
  }
  const cdp = {
    send: (method, params = {}) => ask('cdp', {method, params}),
    on: (event, fn) => { heard.set(event, new Set([...(heard.get(event) || []), fn])); },
    off: (event, fn) => { heard.get(event)?.delete(fn); },
  };
  return {open, close, state: () => ask('state'), cdp};
}
