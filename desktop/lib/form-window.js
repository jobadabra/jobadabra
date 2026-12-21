// "Show in a window": a held hidden-browser form moves into a NEW visible window of Jobadabra's own browser, on a fresh profile of its own.
// Why (owner, 17 Dec 2026, via coordinator 27: "support them all", then D, then "Ship it" on the render): the hidden browser stays headless with no setting; only the
// person's press opens a window (macOS clamps an off-screen window into view, measured, so the hidden one can't be shown). Measured with D: Greenhouse 4/4 fields
// kept in 6.9 s, Ashby 3/3 and its file in 7.1 s; an in-memory step of a one-page app is lost (it opens on its first step).
// What moves: the address, the page's cookies, its origin's storage, the filled answers (typed back with no AI) and the CV the page held. Never a password, never Submit.
// The browser is honest (its own user agent, the automation flag on, no stealth plugin). Its profile is deleted when the window closes (cookies are a sign-in).
// Guards: test/unit/main/form-window.test.js (flags, the move's steps), desktop/integration/extension/form-window.test.mjs (a real browser, headless, a local form).
import fs from 'node:fs';
import path from 'node:path';
import {spawn as spawnProcess} from 'node:child_process';
import {findBackgroundBrowser} from './background-browser-download.js';
import {openCdpSession} from './cdp-session.js';

/** The visible window's size, in CSS pixels: a laptop's, so sites draw their desktop layout. */
export const FORM_WINDOW = Object.freeze({width: 1280, height: 860});
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const MOVE_MS = 30000;

// The caller keeps the original form when the destination stops responding, and closes only this window.
function boundedMove(work) {
  let timer;
  const expired = new Promise(resolve => { timer = setTimeout(() => resolve({ok: false}), MOVE_MS); });
  return Promise.race([work(), expired]).finally(() => clearTimeout(timer));
}

/** Launch flags of a form window: its own fresh profile, a loopback debugging port, honest (the automation flag on, no stealth), no extension. `headless`: tests only. */
export function windowArguments(profile, {headless = false} = {}) {
  return [`--user-data-dir=${profile}`, ...(headless ? ['--headless=new'] : []), '--remote-debugging-port=0', '--enable-automation', '--no-first-run', '--no-default-browser-check',
    '--disable-sync', '--disable-default-apps', '--disable-component-update', '--disable-background-networking', `--window-size=${FORM_WINDOW.width},${FORM_WINDOW.height}`, 'about:blank'];
}

/** The cookie fields Network.setCookies takes (getCookies adds read-only ones it refuses). */
export const settable = cookies => (cookies || []).map(({name, value, domain, path: at, secure, httpOnly, sameSite, expires}) =>
  ({name, value, domain, path: at, secure, httpOnly, ...(sameSite ? {sameSite} : {}), ...(expires > 0 ? {expires} : {})}));

// In the page, before its own scripts, once per origin: the storage the hidden tab held (an item the page already set stays).
const STORAGE = `((s) => { if (location.origin !== s.origin || sessionStorage.getItem('__jobadabra_window')) return;
  const put = (area, items) => { for (const [k, v] of Object.entries(items || {})) { try { if (area.getItem(k) === null) area.setItem(k, v); } catch {} } };
  put(localStorage, s.local); put(sessionStorage, s.session); try { sessionStorage.setItem('__jobadabra_window', '1'); } catch {} })`;

// Resolve the saved option itself, a radio or a box, for both read-back and restore. A name alone identifies a group: every pick of a "pick all that apply" question once landed on its first box (21 Dec 2026).
const OPTION = `((f) => {
  const said = e => (e.labels?.[0]?.innerText || e.getAttribute('aria-label') || e.placeholder || '').trim().slice(0, 300);
  const named = [...document.querySelectorAll('input[type=' + f.type + ']')].filter(e => e.name === (f.name || '') && (!f.id || e.id === f.id)), words = f.type === 'radio' ? f.shown : f.label;
  const matches = f.id || (f.type === 'checkbox' && named.length === 1) ? named : named.filter(e => words && said(e) === words);
  return matches.length === 1 ? matches[0] : null;
})`;

// In the page: the field a snapshot row names (id first, then name; a radio or a box by its name and own label), focused for typing, or how it was set. Never a password field.
const PUT = `((f) => {
  const all = [...document.querySelectorAll('input:not([type=file]):not([type=password]),select,textarea')];
  const e = f.type === 'radio' || f.type === 'checkbox' ? ${OPTION}(f)
    : all.find(x => f.id && x.id === f.id) || all.find(x => f.name && x.name === f.name && x.type === f.type);
  if (!e || e.disabled) return 'none';
  if (e.type === 'checkbox' || e.type === 'radio') { if (e.checked !== (f.value === true)) e.click(); return 'set'; }
  if (e.tagName === 'SELECT') { if (!f.picked) return 'none'; e.value = f.value; e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); return e.value === f.value ? 'set' : 'none'; }
  if (e.value === f.value) return 'set';
  e.focus(); e.select?.(); return 'type';
})`;
const READ = `((f) => {
  const e = f.type === 'radio' || f.type === 'checkbox' ? ${OPTION}(f) : (f.id && document.getElementById(f.id)) || document.getElementsByName(f.name)[0];
  return e ? (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value) : null;
})`;

/** The snapshot rows worth typing back: answered, never a password or a question of the page's own buttons (type 'choice': nothing to type into), a dropdown only when an answer was picked (ready-handoff.js answersFromSnapshot keeps the same rule). */
export const answered = fields => (fields || []).filter(f => f && (f.id || f.name) && f.type !== 'password' && f.type !== 'choice' && (f.type === 'checkbox' || f.type === 'radio' ? f.value === true : f.type === 'select-one' || f.type === 'select-multiple' ? f.picked === true : String(f.value ?? '') !== ''));

/**
 * Types the hidden tab's answers back into the window's page over `cdp` ({send}): a text by real key input (Input.insertText, so a page's own handlers see it), a box or a picked
 * dropdown in the page, and a box left empty there is emptied here when the site ticks it by itself. Asked twice: a page that starts up after load clears what it found. -> {kept, of} of the answered ones.
 */
export async function typeBack(cdp, fields, {wait = pause} = {}) {
  const rows = answered(fields), empty = (fields || []).filter(f => f?.type === 'checkbox' && (f.id || f.name) && f.value === false);
  const evaluate = async (fn, arg) => (await cdp.send('Runtime.evaluate', {expression: `${fn}(${JSON.stringify(arg)})`, returnByValue: true}).catch(() => ({})))?.result?.value;
  const same = async f => { const now = await evaluate(READ, f); return now === f.value; };
  for (let round = 0; round < 2; round += 1) {
    for (const f of [...rows, ...empty]) {
      if (await same(f)) continue;
      if (await evaluate(PUT, f) === 'type') await cdp.send('Input.insertText', {text: String(f.value)}).catch(() => {});
    }
    if (round === 0) await wait(1200);
  }
  let kept = 0;
  for (const f of rows) if (await same(f)) kept += 1;
  return {kept, of: rows.length};
}

/** Puts `file` (a path the app chose) into the page's file slot `slot` (its id or name), under the name the hidden page had. -> true when set. */
async function putFile(cdp, slot, file) {
  const {root} = await cdp.send('DOM.getDocument', {depth: 0});
  const css = `input[type=file]#${CSS_ESCAPE(slot)}, input[type=file][name="${String(slot).replace(/"/g, '\\"')}"]`;
  const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector: css}).catch(() => ({}));
  if (!nodeId) return false;
  await cdp.send('DOM.setFileInputFiles', {nodeId, files: [file]});
  return true;
}
const CSS_ESCAPE = value => String(value).replace(/[^a-zA-Z0-9_-]/g, ch => `\\${ch.codePointAt(0).toString(16)} `);

/**
 * Open one form window and move a hand-off (live.mjs handoffOf: {url, storage: {cookies, origins}, sessionStorage, snapshot}) into it.
 * fileFor(name) -> a path the APP allows for a file slot the hidden page had filled (the person's CV), or null. -> {ok, kept, of, files, error?}.
 * open() launches first: nothing is taken from the hidden tab until a window answers. Then move(handoff) does the rest.
 */
export function createFormWindow(storage, {find = findBackgroundBrowser, spawn = spawnProcess, fetchImpl = globalThis.fetch, openCdp = openCdpSession, headless = false, wait = pause, log = () => {}} = {}) {
  const folder = storage.path('form-windows');
  // A window's profile left behind by an app that quit while it was open: gone once it is a day old (its cookies are a sign-in).
  const sweep = () => { for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) { const at = path.join(folder, name); try { if (Date.now() - fs.statSync(at).mtimeMs > 86400000) fs.rmSync(at, {recursive: true, force: true}); } catch { /* in use */ } } };
  async function open() {
    const executable = find(storage.path('background-browser-runtime'));
    if (!executable) return {ok: false, error: 'Jobadabra\'s browser is not downloaded yet.'};
    sweep();
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    const profile = fs.mkdtempSync(path.join(folder, 'w-'));
    const child = spawn(executable, windowArguments(profile, {headless}), {stdio: 'ignore', windowsHide: false});
    const gone = () => fs.rmSync(profile, {recursive: true, force: true});
    child.on('exit', () => setTimeout(gone, 500));   // the person closed the window: its cookies and storage go with it
    child.on('error', () => {});
    const portFile = path.join(profile, 'DevToolsActivePort');
    let port = 0;
    for (const until = Date.now() + 20000; !port && Date.now() < until;) {
      await wait(100);
      try { port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]) || 0; } catch { /* not yet */ }
    }
    const failed = {ok: false, error: 'Jobadabra\'s browser did not open a window.'};
    if (!port) { child.kill(); return failed; }
    // Any step after the start that throws stops the browser it started: no empty window is left on screen (Claude review on #4838).
    const cdp = await (async () => {
      const list = await (await fetchImpl(`http://127.0.0.1:${port}/json/list`, {signal: AbortSignal.timeout(3000)})).json();
      const tab = (Array.isArray(list) ? list : []).find(target => target.type === 'page');
      return tab?.webSocketDebuggerUrl ? openCdp(tab.webSocketDebuggerUrl) : null;
    })().catch(() => null);
    if (!cdp) { child.kill(); return failed; }
    return {ok: true, close: () => { cdp.detach?.().catch?.(() => {}); child.kill(); }, move: (handoff, fileFor) => boundedMove(() => move(cdp, profile, handoff, fileFor))};
  }
  async function move(cdp, profile, handoff, fileFor = () => null) {
    const origin = handoff.storage?.origins?.[0] || {};
    await cdp.send('Network.enable').catch(() => {});
    const cookies = settable(handoff.storage?.cookies);
    if (cookies.length) await cdp.send('Network.setCookies', {cookies}).catch(() => log('apply', 'form window: cookies not taken', {count: cookies.length}));
    const local = Object.fromEntries((origin.localStorage || []).map(({name, value}) => [name, value]));
    await cdp.send('Page.enable').catch(() => {});
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {source: `${STORAGE}(${JSON.stringify({origin: origin.origin || '', local, session: handoff.sessionStorage || {}})})`}).catch(() => {});
    let loadTimer;
    const loaded = new Promise(resolve => {
      cdp.on('Page.loadEventFired', () => resolve(true));
      loadTimer = setTimeout(() => resolve(false), 20000);
    });
    try {
      const navigation = await cdp.send('Page.navigate', {url: handoff.url});
      if (navigation?.errorText || !await loaded) return {ok: false};
    } finally { clearTimeout(loadTimer); }
    const {kept, of} = await typeBack(cdp, handoff.snapshot?.fields, {wait});
    let files = 0;
    for (const slot of (handoff.snapshot?.files || []).filter(f => f.name && f.slot)) {
      const from = fileFor(slot.name);
      if (!from) continue;
      const named = path.join(profile, 'files', path.basename(slot.name));   // the page sees the name it had
      fs.mkdirSync(path.dirname(named), {recursive: true});
      fs.copyFileSync(from, named);
      if (await putFile(cdp, slot.slot, named).catch(() => false)) files += 1;
    }
    await cdp.send('Page.bringToFront').catch(() => {});
    await cdp.detach?.().catch?.(() => {});
    return {ok: true, kept, of, files};
  }
  return {open};
}
