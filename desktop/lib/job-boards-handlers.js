// The job boards the person adds (Settings → Employers & job boards → Add a job board), over IPC: check an address (the engine reads the page once, src/sources/added_board_check.py), add the row
// it gave, remove it, ask Jobadabra to support a board it can't read, and hear the answer once. The pasted address is the person's data: it goes to the engine and the store only, never to a log
// (logArgs) and never to the site; an ask sends the site's name and a fixed word (POST /api/board-asks), and only on the person's press.
// Guarded by test/unit/main/job-boards-handlers.test.js.
import * as engine from './store/engine.js';
import * as pipelineRun from './pipeline-run.js';
import * as hosted from './hosted-search.js';
import {installId} from './app-feedback.js';
import {forgetToken, installToken} from './install-token.js';
import {SITE, betaHeader, enabled} from './recipes.js';

export const MAX_BOARDS = 10;                        // owner, 15 Dec 2026: 10 a person (src/sources/added_boards.py MAX_BOARDS reads no more)
export const ASKED_FILE = 'data/board-asks.json';   // [{host, url}]: what was asked for and not answered yet, so a board supported later goes on at the address the person pasted
const READS_FILE = 'data/added_boards.json';         // the last read of each added board, by address (the engine's cache)
const NEWS_EVERY_MS = 12 * 3600 * 1000;
// A check's reason to the site's fixed word (jobadabra-web shared/added-boards.js WHYS); a reason not here cannot be asked for: a login, a wrong address, the person's own limit.
export const ASK_WHY = {refuses: 'refuses', unreadable: 'unreadable', no_jobs: 'no_jobs', search_lost: 'search_lost'};

const DEMO_ANSWERS = {'partly.example': {ok: true, partly: true, searched: true, kind: 'board', name: 'Harbour Jobs', jobs: 3, fit: 1}, 'members.example': {ok: false, reason: 'login'}, 'closed.example': {ok: false, reason: 'refuses'}, 'northwind.example': {ok: true, kind: 'employer', name: 'Northwind Robotics', jobs: 12, fit: 3}};
const demoAnswer = url => { try { return DEMO_ANSWERS[new URL(url).hostname] || {ok: true, kind: 'board', name: 'Harbour Jobs', jobs: 28, fit: 6}; } catch { return {ok: false, reason: 'address'}; } };
/** Whether a store row is a board the person added: the only rows this file removes or counts. The renderer's twin: renderer/employers-view.js ownBoard. */
export const isOwn = row => row?.kind === 'Job board' && row?.origin === 'Your list';
const json = (storage, file, empty) => { try { return JSON.parse(storage.readText(file) || '') ?? empty; } catch { return empty; } };
const hostOf = url => { try { return new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };

/** The rows with each added board's last read: `last` = {state, fit, at}, or nothing before its first search. Never the number of jobs read: it counts jobs the person did not ask for. */
export function withReads(storage, rows) {
  const reads = json(storage, READS_FILE, {});
  return rows.map(row => {
    const read = isOwn(row) && reads[row.feed || row.careers_url];
    if (!read) return row;
    return {...row, ...(read.state === 'browser' ? {feed_status: 'Manual watch'} : {}), last: {state: read.state, fit: Number(read.relevant) || 0, at: read.at}};   // refused now: "Feed found" would be untrue
  });
}

/** The added boards as Always on takes them (jobadabra-web api/hosted-state.js boardsOf): [{url, name}], each at the address its searches read. Throws when the store does not answer. */
export const ownBoards = async (storage, call = engine.call) => ((await call(storage, 'employers', 'list', {active: true})) || []).filter(isOwn)
  .map(row => ({url: row.feed || row.careers_url, name: row.name}));

/** Everything the handlers do, with its outside parts handed in: `run` the engine, `call` the store, `fetcher` the site. */
export function jobBoards(storage, {log = () => {}, run = pipelineRun.run, call = engine.call, fetcher = globalThis.fetch, base = SITE, token = installToken, now = Date.now} = {}) {
  let last = null;   // {url, answer}: the check the person is looking at, so Add saves exactly what it showed and the page is not read twice
  const list = async () => (await call(storage, 'employers', 'list', {active: null})) || [];

  async function check(url) {
    const own = (await list()).filter(isOwn), started = now();
    if (own.some(row => row.active && row.careers_url === url)) return {ok: false, reason: 'already'};
    if (own.length >= MAX_BOARDS) return {ok: false, reason: 'full'};
    const {code, stdout} = await run(storage, ['src.desktop', 'board-check', url], undefined, {}, {logArgs: ['src.desktop', 'board-check'], privateOutput: true});
    let answer = null;
    try { answer = code === 0 ? JSON.parse(String(stdout).trim().split('\n').pop()) : null; } catch { answer = null; }
    answer ||= {ok: false, reason: 'later'};   // the engine itself stopped: no verdict on the board
    // The same board typed another way (no https://, capitals in the host): the engine's own address, the one saved, is what decides.
    if (answer.ok && answer.kind === 'board' && own.some(row => row.active && row.careers_url === answer.row?.careers_url)) answer = {ok: false, reason: 'already'};
    log('boards', 'checked', {ok: !!answer.ok, kind: answer.kind || '', partly: !!answer.partly, reason: answer.reason || '', ms: now() - started});
    last = {url, answer};
    return answer;
  }

  async function add(url) {
    const answer = last?.url === url ? last.answer : await check(url);
    if (!answer.ok) return answer;
    const rows = await list(), taken = name => rows.find(row => String(row.name).toLowerCase() === name.toLowerCase());
    let name = answer.row.name;
    // One row per name in every store: a second search on the same board is its own row, and never writes over the first or over an employer of that name.
    if (answer.kind === 'board') for (let n = 2; taken(name) && taken(name).careers_url !== answer.row.careers_url; n++) name = `${answer.row.name} ${n}`;
    const known = answer.kind === 'employer' && taken(name);
    const row = known ? {name: known.name, active: true, ...(known.slug ? {} : {ats: answer.row.ats, slug: answer.row.slug, feed: answer.row.feed, feed_status: answer.row.feed_status, integration: answer.row.integration})}
      : {...answer.row, name, added: new Date(now()).toISOString().slice(0, 10)};
    await call(storage, 'employers', 'upsert', {employer: row});
    log('boards', 'added', {kind: answer.kind, partly: !!answer.partly, by: 'person'});
    last = null;
    const {row: _row, ...shown} = answer;
    return {...shown, name: row.name};
  }

  async function remove(id) {
    const row = (await list()).find(each => each.id === id);
    if (!isOwn(row)) return {ok: false, error: 'Not a board you added'};
    await call(storage, 'employers', 'remove', {name: row.name});
    log('boards', 'removed', {id, by: 'person'});
    return {ok: true};
  }

  // One call to the site with this install's token, asked again once after a 401 (a token from before a key change).
  async function site(method, body) {
    const id = installId(storage);
    const once = async () => {
      const bearer = await token(storage, id, 'index', {base, fetcher});
      return bearer ? fetcher(`${base}/api/board-asks`, {method, headers: {Authorization: `Bearer ${bearer}`, 'X-Install-Id': id, 'Content-Type': 'application/json', ...betaHeader(storage)},
        ...(body ? {body: JSON.stringify(body)} : {})}) : null;
    };
    let response = await once();
    if (response?.status === 401) { forgetToken(storage, 'index'); response = await once(); }
    return response?.ok ? response.json() : null;
  }

  async function ask(url, reason) {
    const host = hostOf(url), why = ASK_WHY[reason];
    if (!host || !why) return {ok: false};
    const country = String(json(storage, 'config/search.json', {})?.google_jobs?.country || '').toLowerCase();
    let sent = null;
    try { sent = enabled(storage) ? await site('POST', {host, why, ...(/^[a-z]{2}$/.test(country) ? {country} : {})}) : null; } catch { sent = null; }
    if (sent?.ok) storage.writeText(ASKED_FILE, JSON.stringify([...json(storage, ASKED_FILE, []).filter(one => one.host !== host), {host, url}]));
    log('boards', 'asked', {ok: !!sent?.ok, why});
    return {ok: !!sent?.ok};
  }

  /** The answers to this install's asks, each said once: [{host, name, state: 'added' | 'readable' | 'declined'}]. A supported board goes on by itself at the address kept here (owner, 15 Dec 2026). */
  async function news() {
    const asked = json(storage, ASKED_FILE, []), seen = storage.settings().boardNewsAt || 0;
    if (!asked.length || !enabled(storage) || now() - seen < NEWS_EVERY_MS) return [];
    storage.saveSettings({boardNewsAt: now()});
    let said = null;
    try { said = await site('GET'); } catch { said = null; }
    if (!said?.ok) return [];
    const out = [];
    for (const one of asked) {
      if (said.declined?.includes(one.host)) out.push({host: one.host, name: one.host, state: 'declined'});
      else if (said.supported?.includes(one.host)) {
        const answer = await add(one.url).catch(() => ({ok: false, reason: 'later'}));
        if (answer.reason !== 'later') out.push({host: one.host, name: answer.name || one.host, state: answer.ok || answer.reason === 'already' ? 'added' : 'readable'});   // later: said at the next look
      }
    }
    if (!out.length) return [];
    const told = out.map(one => one.host);
    storage.writeText(ASKED_FILE, JSON.stringify(asked.filter(one => !told.includes(one.host))));
    await site('POST', {told}).catch(() => null);   // not heard by the site: it answers the same again, and this computer no longer has the ask
    return out;
  }
  return {check, add, remove, ask, news};
}

// Registers the IPC answers of the "Add a job board" dialog (boardCheck, boardAdd, boardRemove, boardAsk, boardNews) on ipcMain; called by employers-handlers.js.
// In the demo the answers are made up and nothing is written. A failure comes back to the window as {ok: false, reason}; never thrown. It also hands Always on its list (ownBoards).
export function registerJobBoardsHandlers({ipcMain, storage, DEMO, log, call}) {
  const boards = jobBoards(storage, {log, ...(call ? {call} : {})});
  const safe = (work, demo) => async (_, ...args) => {
    if (DEMO) return demo(...args);
    try { return await work(...args); } catch (error) { log('boards', 'not done', {error: error.message}); return {ok: false, reason: 'later', error: error.message}; }
  };
  ipcMain.handle('boardCheck', safe(url => boards.check(String(url || '').trim()), demoAnswer));
  hosted.listBoardsWith(own => ownBoards(own, call || engine.call));
  // Always on searches the same boards: a change goes to our servers at once (only while it is on; a failed copy is sent again at the next start).
  const told = work => async (...args) => { const out = await work(...args); if (out?.ok && hosted.state(storage).on) hosted.pushConfig(storage).catch(() => {}); return out; };
  ipcMain.handle('boardAdd', safe(told(url => boards.add(String(url || '').trim())), demoAnswer));
  ipcMain.handle('boardRemove', safe(told(boards.remove), () => ({ok: true})));
  ipcMain.handle('boardAsk', safe((url, reason) => boards.ask(String(url || '').trim(), reason), () => ({ok: true})));
  ipcMain.handle('boardNews', async () => (DEMO ? [] : boards.news().catch(error => { log('boards', 'news not read', {error: error.message}); return []; })));
}
