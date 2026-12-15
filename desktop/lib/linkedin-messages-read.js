// LinkedIn messages, read directly: one read-only visit to LinkedIn messaging in the read's own short-lived hidden browser (owner, 15 Dec 2026: "let's not rely on gmail. Let's read it
// directly from linkedin … headlessly via chromium"; choice (A): "Whole text with every non-GET request to linkedin.com blocked via CDP Fetch, up to 5 changed conversations a read,
// 4–8 s apart"). The sign-in goes in and out exactly as for LinkedIn jobs (lib/linkedin-jar.js). Read-only by construction: every request the tab makes that is not a GET, HEAD or
// OPTIONS is failed before it leaves (no send, no "seen", no mark as read, no tracking write), and nothing is clicked or typed. A sign-in page, a checkpoint or a 401/403/429/999
// ends the read with no retry (a 429/999 also pauses LinkedIn a day). Invariant: the session value is only in the `Storage.setCookies` call; message text only in the result.
// Guard: test/unit/main/linkedin-messages-read.test.js.
import {openCdpSession} from './cdp-session.js';
import {jar} from './linkedin-jar.js';
import {changedSince, newMessages, nextCursor, readList, readThread} from './linkedin-messages-page.js';

export const INBOX = 'https://www.linkedin.com/messaging/';
const LIMITED = new Set([401, 403, 429, 999]);   // 999 is the status LinkedIn answers automated reads with
const READS = new Set(['GET', 'HEAD', 'OPTIONS']);
const WALL = {'/login': 'signed-out', '/uas': 'signed-out', '/authwall': 'signed-out', '/signup': 'signed-out', '/checkpoint': 'check', '/add-phone': 'check'};   // the sign-in window's own list (lib/linkedin-signin-window.js)
const DAY_MS = 24 * 3600 * 1000;

/** Which wall a page path is, or null. */
export const wallOf = path => Object.entries(WALL).find(([start]) => String(path || '').startsWith(start))?.[1] || null;
const onLinkedin = url => { try { return /(^|\.)linkedin\.com$/.test(new URL(url).hostname); } catch { return false; } };

/** The tab's guard: GET/HEAD/OPTIONS go on, anything else is failed in the browser (counted, never logged with its address). Each verdict still on its way is kept in
 * `blocked.pending`, so the read can wait for them before the guard goes (leave below). */
export function guard(cdp, blocked) {
  blocked.pending ||= new Set();
  cdp.on('Fetch.requestPaused', ({requestId, request}) => {
    const read = READS.has(String(request?.method || '').toUpperCase());
    if (!read) blocked.count += 1;
    const verdict = cdp.send(read ? 'Fetch.continueRequest' : 'Fetch.failRequest', read ? {requestId} : {requestId, errorReason: 'BlockedByClient'}).catch(() => {});
    blocked.pending.add(verdict);
    verdict.finally(() => blocked.pending.delete(verdict));
  });
  return cdp.send('Fetch.enable', {patterns: [{urlPattern: '*', requestStage: 'Request'}]});
}

const evaluate = async (cdp, fn) => (await cdp.send('Runtime.evaluate', {expression: `(${fn.toString()})()`, returnByValue: true}))?.result?.value;

// Wait until the page shows what `ready` wants, a wall, a slow-down status or the time is up. -> {value} | {stop: verdict}.
async function waitFor(cdp, fn, ready, {seen, signal, waitMs, pause}) {
  for (const until = Date.now() + waitMs; ; ) {
    if (seen.status) return {stop: 'limited'};
    if (signal?.aborted) return {stop: 'stopped'};
    const value = await evaluate(cdp, fn).catch(() => null);
    const wall = wallOf(value?.path);
    if (wall) return {stop: wall};
    if (value && ready(value)) return {value};
    if (Date.now() >= until) return {stop: 'failed'};   // never ready in time: not a page read (an empty conversation is not "nothing new")
    await pause(500);
  }
}

/**
 * One read. `session` {li_at, JSESSIONID?}; `cursor` the last read's (null the first time: only noted); `browser` the read's own started hidden browser ({send, targetSocket}).
 * -> {state: 'done'|'signed-out'|'check'|'limited'|'failed'|'stopped', conversations?, cursor?, baseline?, blocked, pauseUntil?}
 */
export async function readMessages({browser, session, cursor, openCdp = openCdpSession, signal = null, now = Date.now, pause = ms => new Promise(resolve => setTimeout(resolve, ms)),
  waitMs = 30000, gap = () => 4000 + Math.random() * 4000}) {
  const cookies = Object.entries(session), seen = {status: 0}, blocked = {count: 0};
  let targetId = null, cdp = null, out = {state: 'failed'};
  try {
    await browser.send('Storage.setCookies', {cookies: jar(cookies, now(), false)});
    ({targetId} = await browser.send('Target.createTarget', {url: 'about:blank'}));
    cdp = await openCdp(await browser.targetSocket(targetId));
    cdp.on('Network.responseReceived', ({type, response} = {}) => {
      if (type === 'Document' && LIMITED.has(response?.status) && !seen.status && onLinkedin(response.url)) seen.status = response.status;
    });
    await cdp.send('Network.enable');
    await guard(cdp, blocked);
    const options = {seen, signal, waitMs, pause};
    await cdp.send('Page.navigate', {url: INBOX});
    const list = await waitFor(cdp, readList, value => value.items?.length > 0, options);
    if (list.stop) return (out = {state: list.stop});   // 'failed' too when no conversation link ever showed: not a messaging page we know; never guessed
    const items = list.value.items;
    const changed = changedSince(items, cursor), conversations = [], opened = [];
    let stopped = null;   // why a conversation ended the read early (a wall, a slow-down, Stop, or one that did not load), kept as the read's verdict
    for (const item of changed) {
      await pause(gap());
      if (signal?.aborted) return (out = {state: 'stopped'});
      await cdp.send('Page.navigate', {url: item.url});
      const thread = await waitFor(cdp, readThread, value => value.messages?.length > 0 && value.path.includes(item.thread), options);
      if (thread.stop) { stopped = thread.stop; break; }
      const messages = thread.value.messages || [];
      const fresh = newMessages(messages, item.name, cursor?.threads?.[item.thread]?.last);
      conversations.push({thread: item.thread, url: item.url, name: item.name, messages: fresh});
      opened.push({thread: item.thread, last: messages.at(-1)?.id || ''});
    }
    const at = new Date(now()).toISOString();
    out = {state: stopped || 'done', conversations, cursor: nextCursor(cursor, items, opened, at), baseline: !cursor?.threads};
    return out;
  } catch {
    return (out = {state: 'failed'});
  } finally {
    // The read's own browser ends here, killed with the net still on (owner, 16 Dec 2026: "kill, don't close"): no tab is closed or left and the guard is not detached
    // first, so the page never runs pagehide or unload and nothing paused is let go. The session goes with the browser's folder (lib/linkedin-browser.js dispose).
    await browser.kill().catch(() => {});
    await cdp?.detach().catch(() => {});
    out.blocked = blocked.count;
    if (seen.status === 429 || seen.status === 999) out.pauseUntil = new Date(now() + DAY_MS).toISOString();
    if (seen.status) out.state = 'limited';
  }
}
