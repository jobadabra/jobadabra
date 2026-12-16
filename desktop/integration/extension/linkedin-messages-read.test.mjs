// Guard: safety — reading LinkedIn messages must change nothing on LinkedIn: no message sent, no conversation marked seen or read, no write of any kind leaves the browser.
// Job: assert state
// Why (owner, 15 Dec 2026: "let's not rely on gmail. Let's read it directly from linkedin"; choice (A): "every non-GET request to linkedin.com blocked via CDP Fetch"): LinkedIn's own
// page tells the server a conversation was seen or read as soon as it is open. This proves, on a real headless Chromium, that the read (lib/linkedin-messages-read.js) with its guard
// lets none of those writes out while the page's own script sends them (the positive control: the same page opened without the guard does reach the server with them), and that
// the page readers (lib/linkedin-messages-page.js) read the hand-written messaging pages in fixtures/linkedin-messaging: the list, and the whole text of a changed conversation.
// Real: Chromium, the read, its guard, its readers, its walls. Stood in: LinkedIn (www.linkedin.com mapped to a local https server serving the fixtures), the session (a FAKE value).
// Nothing reaches the owner's app, a profile, their LinkedIn or a real site.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, clocked} from '../../e2e/lib/test-clock.mjs';
import {readMessages} from '../../lib/linkedin-messages-read.js';
import {nextCursor} from '../../lib/linkedin-messages-page.js';

const TEST_MS = 300000;   // 60+ reads, each in its own launched browser (~2 s)
const PAGES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'linkedin-messaging');
const SESSION = {li_at: 'FAKE-LI-AT-integration-0003'};

async function linkedinStandIn() {
  const certs = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-li-msg-certs-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=jp-li', '-keyout', path.join(certs, 'key.pem'), '-out', path.join(certs, 'cert.pem')], {stdio: 'ignore'});
  const requests = [];
  const server = https.createServer({key: fs.readFileSync(path.join(certs, 'key.pem')), cert: fs.readFileSync(path.join(certs, 'cert.pem'))}, (request, response) => {
    requests.push({method: request.method, path: request.url, cookie: String(request.headers.cookie || '')});
    request.resume();
    const thread = /^\/messaging\/thread\/([^/]+)\//.exec(request.url)?.[1];
    const file = request.url.startsWith('/messaging/') && !thread ? 'inbox.html' : thread ? `thread-${thread}.html` : null;
    if (request.method === 'GET' && file && fs.existsSync(path.join(PAGES, file))) { response.writeHead(200, {'content-type': 'text/html'}); return response.end(fs.readFileSync(path.join(PAGES, file))); }
    response.writeHead(204); response.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {requests, server, port: server.address().port, certs};
}

/** The read's browser seams over a Playwright browser: browser-level CDP for cookies, a page per tab, a page-level CDP session for the tab. */
function asOwnedBrowser(context, level) {
  const pages = new Map();
  return {
    send: async (method, params) => {
      if (method === 'Target.createTarget') { const page = await context.newPage(); const id = `P${pages.size + 1}`; pages.set(id, page); return {targetId: id}; }
      if (method === 'Target.closeTarget') { await pages.get(params.targetId)?.close(); return {}; }
      // The owned browser's tabs share its one cookie jar; here the jar is the test's context.
      if (method === 'Storage.getCookies') return {cookies: await context.cookies()};
      if (method === 'Storage.setCookies') {
        await context.addCookies(params.cookies.map(({url, domain, path: at = '/', ...c}) => ({...c, ...(url ? {url} : {domain, path: at}), sameSite: c.sameSite || 'Lax', ...(c.expires !== undefined ? {expires: c.expires} : {})})));
        return {};
      }
      return level.send(method, params);
    },
    targetSocket: async id => id,
    openCdp: async id => context.newCDPSession(pages.get(id)),
  };
}

const READS = 62;   // the coordinator's bar: 60+ pages, 0 writes reaching the guarded stand-in
const args = port => [`--host-resolver-rules=MAP www.linkedin.com 127.0.0.1:${port}`, '--ignore-certificate-errors', '--headless=new'];

// The launched browser's whole process tree, found by a marker on its main process's command line (Playwright's Browser has no process()).
function treeOf(marker) {
  const all = execFileSync('ps', ['-A', '-ww', '-o', 'pid=,ppid=,command='], {encoding: 'utf8'}).split('\n').map(line => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(([, pid, ppid, command]) => ({pid: Number(pid), ppid: Number(ppid), command}));
  const tree = new Set(all.filter(p => p.command.includes(marker) && !p.command.includes('--type=')).map(p => p.pid));
  for (let grew = tree.size > 0; grew;) { grew = false; for (const p of all) if (!tree.has(p.pid) && tree.has(p.ppid)) { tree.add(p.pid); grew = true; } }
  return [...tree];
}

/**
 * One read in its own launched browser, ended as the app ends it: its process tree killed (SIGKILL), never closed. -> {out, killed}: killed is false when the read never asked for
 * its kill or the kill found no process. Why (16 Dec 2026, Linux CI on #4801): this kill called browser.process(), which Playwright's Browser does not have; the TypeError was
 * swallowed by the read, which then detached its guard and let a paused "mark as read" go, 1 read in about 900. Each read now asserts it really ended by a kill.
 */
async function ownedRead(port, cursor) {
  const marker = `--jp-li-read=${process.pid}-${Math.random().toString(36).slice(2)}`;   // an unknown switch: Chromium ignores it, ps shows it
  const browser = await chromium.launch({headless: true, args: [...args(port), marker]});
  const context = await browser.newContext({ignoreHTTPSErrors: true});
  const owned = asOwnedBrowser(context, await browser.newBrowserCDPSession());
  const gone = new Promise(resolve => browser.once('disconnected', resolve));
  let killed = false;
  owned.kill = async () => {   // as lib/background-browser.js kill: the process tree, no Browser.close
    const pids = treeOf(marker);
    if (!pids.length) return false;
    for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } }   // ESRCH: gone with its parent
    await gone;
    killed = true;
    return true;
  };
  try {
    return {out: await readMessages({browser: owned, session: SESSION, cursor, openCdp: owned.openCdp, gap: () => 0, waitMs: 10000}), killed};
  } finally {
    if (browser.isConnected()) await browser.close();   // only if a read threw before its own end
  }
}

test('reading LinkedIn messages lets no write out (positive control: the same page closed gracefully does) and reads the whole text of a changed conversation', {timeout: TEST_MS + CLOSE_MS}, clocked(TEST_MS, async () => {
  // Two stand-ins, so the control's own writes can never read as a leak (split attribution): `control` for the page as a person would close it, `site` for the reads.
  const control = await linkedinStandIn(), site = await linkedinStandIn();
  try {
    // Positive control: LinkedIn's page, opened and closed gracefully as a person would, tells the server it was seen (on load) and, on the way out, sends its beacon.
    const plain = await chromium.launch({headless: true, args: args(control.port)});
    const context = await plain.newContext({ignoreHTTPSErrors: true});
    for (let n = 0; n < 10; n++) {
      const page = await context.newPage();
      await page.goto('https://www.linkedin.com/messaging/thread/2-ZjQ5abc/');
      await page.close({runBeforeUnload: true});
    }
    for (let wait = 0; wait < 60 && !control.requests.some(r => r.path.includes('seenReceipt')); wait++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(control.requests.some(r => r.method === 'POST' && r.path.includes('markRead')), 'the fixture\'s own script sends its "read" write');
    assert.ok(control.requests.some(r => r.method === 'POST' && r.path.includes('seenReceipt')), 'a graceful close does send the "seen" beacon');
    await plain.close();

    // The first read only notes the list; Jane's conversation then changed (the cursor had an older line for it).
    const firstRead = await ownedRead(site.port, null), first = firstRead.out;
    assert.equal(firstRead.killed, true, 'the read ended by a kill of its browser\'s process tree');
    assert.equal(first.state, 'done');
    assert.deepEqual(Object.keys(first.cursor.threads), ['2-ZjQ5abc', '2-YmF5def', '2-Q2xvghi']);
    assert.deepEqual(first.conversations, []);
    const older = {...first.cursor, threads: {...first.cursor.threads, '2-ZjQ5abc': {sig: '11:02|Jane: earlier line', last: 'urn:li:msg_message:(urn:li:fsd_profile:me,2-ZjQ5abc-1)'}}};
    const secondRead = await ownedRead(site.port, older), second = secondRead.out;
    assert.equal(secondRead.killed, true, 'the read ended by a kill of its browser\'s process tree');
    assert.equal(second.state, 'done');
    const [jane] = second.conversations;
    assert.equal(jane.name, 'Jane Doe');
    assert.deepEqual(jane.messages.map(m => [m.from, m.mine]), [['Jane Doe', false], ['Jane Doe', false]], 'the grouped second message is Jane\'s too');
    assert.match(jane.messages[1].text, /WHOLE-TEXT-7781/);
    assert.deepEqual(second.cursor.pending, []);
    assert.equal(nextCursor(second.cursor, [], [], 'x').pending.length, 0);
    assert.ok(second.blocked >= 2, 'the page\'s own "seen" and "read" writes on load were stopped in the browser');

    // Under repeats: the conversation read again and again, each read ended by a kill; neither its writes on load nor a beacon on the way out ever reach LinkedIn.
    for (let again = 2; again < READS; again++) {
      const {out, killed} = await ownedRead(site.port, older);
      assert.deepEqual([out.state, killed], ['done', true], `read ${again + 1} ends done, by a kill`);
    }
    const writes = site.requests.filter(r => !['GET', 'HEAD', 'OPTIONS'].includes(r.method));
    assert.deepEqual(writes, [], `no write reached LinkedIn in ${READS} reads`);
    assert.ok(site.requests.some(r => r.cookie.includes(SESSION.li_at)), 'the reads went with the session');
  } finally {
    for (const stand of [control, site]) { stand.server.close(); fs.rmSync(stand.certs, {recursive: true, force: true}); }
  }
}));
