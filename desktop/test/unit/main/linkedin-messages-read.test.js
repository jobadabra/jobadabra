// LinkedIn messages, read directly (lib/linkedin-messages-read.js, lib/linkedin-messages-page.js): the read is read-only by construction (every non-GET request failed in the
// browser), opens at most 5 changed conversations and stops at the first one already read, ends at a sign-in page, a check or a slow-down with no retry, and the session
// leaves the browser on every way out. All seams are fakes: no real browser, Keychain or LinkedIn (no test uses anyone's session).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readMessages, guard, wallOf} from '../../../lib/linkedin-messages-read.js';
import {changedSince, newMessages, nextCursor, signature} from '../../../lib/linkedin-messages-page.js';

const SECRET = 'FAKE-LI-AT-messages-0001';
const SESSION = {li_at: SECRET, JSESSIONID: '"ajax:1"'};
const NOW = Date.parse('2026-12-15T13:40:00.000Z');
const item = (n, time = '13:0' + (n % 10), snippet = `last line ${n}`) => ({thread: `2-T${n}`, url: `https://www.linkedin.com/messaging/thread/2-T${n}/`, name: `Person ${n}`, time, snippet});

/** A LinkedIn that answers each navigation with `pages[url]` ({path, items} | {path, messages}) and a document status. */
function rig({items = [], threads = {}, inboxPath = '/messaging/', status = 0, threadPath = null} = {}) {
  const calls = [], navigated = [], listeners = {};
  let url = 'about:blank';
  const cdp = {
    on: (event, fn) => { (listeners[event] ||= []).push(fn); },
    detach: async () => { calls.push('detach'); },
    send: async (method, params = {}) => {
      calls.push(method);
      if (method === 'Page.navigate') {
        url = params.url;
        if (url === 'about:blank') { calls.push('blank'); return {}; }   // the way out (lib/linkedin-messages-read.js leave): not a LinkedIn page
        navigated.push(url);
        if (status) listeners['Network.responseReceived']?.forEach(fn => fn({type: 'Document', response: {status, url}}));
        return {};
      }
      if (method !== 'Runtime.evaluate') return {};
      if (params.expression === 'location.href') return {result: {value: url}};
      const thread = /thread\/([^/]+)/.exec(url)?.[1];
      if (params.expression.includes('function readList')) return {result: {value: {path: inboxPath, items}}};
      return {result: {value: {path: threadPath || `/messaging/thread/${thread}/`, messages: threads[thread] || []}}};
    },
  };
  const browser = {
    send: async (method, params) => {
      calls.push([method, params]);
      if (method === 'Target.createTarget') return {targetId: 'T1'};
      if (method === 'Storage.getCookies') return {cookies: [{name: 'li_at', domain: '.www.linkedin.com', path: '/'}]};
      return {};
    },
    targetSocket: async () => 'ws://127.0.0.1/x',
    kill: async () => { calls.push('kill'); return true; },   // the read's own browser ends by a kill (lib/background-browser.js kill)
  };
  const run = cursor => readMessages({browser, session: SESSION, cursor, openCdp: async () => cdp, now: () => NOW, pause: async () => {}, waitMs: 0, gap: () => 0});
  const cookieCalls = () => calls.filter(call => Array.isArray(call) && call[0] === 'Storage.setCookies').map(call => call[1].cookies);
  return {run, calls, navigated, listeners, cookieCalls, cdp, browser};
}

test('only GET, HEAD and OPTIONS leave the tab: a send, a "seen" receipt or any write is failed in the browser', async () => {
  const sent = [], blocked = {count: 0}, listeners = {};
  const cdp = {on: (event, fn) => { listeners[event] = fn; }, send: async (method, params) => { sent.push([method, params]); return {}; }};
  await guard(cdp, blocked);
  assert.deepEqual(sent[0], ['Fetch.enable', {patterns: [{urlPattern: '*', requestStage: 'Request'}]}]);
  for (const method of ['GET', 'POST', 'head', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) listeners['Fetch.requestPaused']({requestId: method, request: {method, url: 'https://www.linkedin.com/voyager/api/x'}});
  await new Promise(resolve => setImmediate(resolve));
  const verdicts = Object.fromEntries(sent.slice(1).map(([method, params]) => [params.requestId, method]));
  assert.deepEqual(verdicts, {GET: 'Fetch.continueRequest', head: 'Fetch.continueRequest', OPTIONS: 'Fetch.continueRequest',
    POST: 'Fetch.failRequest', PUT: 'Fetch.failRequest', DELETE: 'Fetch.failRequest', PATCH: 'Fetch.failRequest'});
  assert.equal(blocked.count, 4);
});

test('the guard is on before the first page loads, and the read never clicks, types or inserts', async () => {
  const r = rig({items: [item(1)]});
  await r.run(null);
  const order = r.calls.filter(call => typeof call === 'string');
  assert.ok(order.indexOf('Fetch.enable') >= 0 && order.indexOf('Fetch.enable') < order.indexOf('Page.navigate'));
  assert.deepEqual(order.filter(method => /^Input\.|DOM\.set|Runtime\.callFunctionOn/.test(method)), []);
});

test('the first read only notes the list: no conversation is opened and every one gets its signature', async () => {
  const r = rig({items: [item(1), item(2)]});
  const out = await r.run(null);
  assert.equal(out.state, 'done');
  assert.equal(out.baseline, true);
  assert.deepEqual(r.navigated, ['https://www.linkedin.com/messaging/']);
  assert.equal(out.cursor.threads['2-T2'].sig, signature(item(2)));
});

test('a later read opens the changed conversations from the top and stops at the first one already read', async () => {
  const cursor = nextCursor(null, [item(1), item(2), item(3)], [], 'x');
  const changed = item(9, '13:35', 'Hi, a role at Zeta');
  const r = rig({items: [changed, item(1), item(2), item(3)], threads: {'2-T9': [{id: 'u1', from: 'Person 9', text: 'Hi, a role at Zeta. Whole text here.', other: true}]}});
  const out = await r.run(cursor);
  assert.deepEqual(r.navigated, ['https://www.linkedin.com/messaging/', changed.url]);
  assert.deepEqual(out.conversations, [{thread: '2-T9', url: changed.url, name: 'Person 9', messages: [{id: 'u1', from: 'Person 9', text: 'Hi, a role at Zeta. Whole text here.', mine: false}]}]);
  assert.equal(out.cursor.threads['2-T9'].last, 'u1');
});

test('at most 5 conversations a read; the ones not opened stay changed for the next read', async () => {
  const before = [item(1)], cursor = nextCursor(null, before, [], 'x');
  const fresh = [20, 21, 22, 23, 24, 25, 26].map(n => item(n));
  const r = rig({items: [...fresh, ...before], threads: Object.fromEntries(fresh.map(i => [i.thread, [{id: `m${i.thread}`, from: i.name, text: 'x', other: true}]]))});
  const out = await r.run(cursor);
  assert.equal(r.navigated.length, 1 + 5);
  assert.deepEqual(changedSince([...fresh, ...before], out.cursor).map(i => i.thread), ['2-T25', '2-T26']);
});

for (const [kind, setup, verdict] of [
  ['the sign-in page', {inboxPath: '/login'}, 'signed-out'],
  ['a checkpoint', {inboxPath: '/checkpoint/challenge/x'}, 'check'],
  ['a 429', {status: 429}, 'limited'],
  ['a 999', {status: 999}, 'limited'],
  ['no conversation link at all', {items: []}, 'failed'],
]) {
  test(`${kind} ends the read as ${verdict}, with no retry, and the session leaves with the killed browser`, async () => {
    const r = rig(setup);
    const out = await r.run(nextCursor(null, [item(1)], [], 'x'));
    assert.equal(out.state, verdict);
    assert.equal(r.navigated.length, 1);
    const [set] = r.cookieCalls();
    assert.ok(set.some(c => c.value === SECRET));
    assert.equal(r.calls.filter(call => call === 'kill').length, 1, 'the browser is killed, whatever ended the read (its folder, with the session, then goes: lib/linkedin-browser.js dispose)');
    if (setup.status === 429 || setup.status === 999) assert.ok(Date.parse(out.pauseUntil) > NOW);
    assert.doesNotMatch(JSON.stringify(out), new RegExp(SECRET));
  });
}

test('a wall met inside a conversation stops there; what was read before it is kept', async () => {
  const cursor = nextCursor(null, [item(1)], [], 'x');
  const r = rig({items: [item(8), item(1)], threadPath: '/checkpoint/challenge'});
  const out = await r.run(cursor);
  assert.equal(out.state, 'check');
  assert.equal(r.navigated.length, 2);
});

test('whose a message is, and which are new', () => {
  const page = [{id: 'a', from: 'Jane Doe', text: 'old', other: null}, {id: 'b', from: 'Sam Me', text: 'my reply', other: null},
    {id: 'c', from: 'Jane Doe', text: 'new 1', other: null}, {id: 'd', from: 'Jane Doe', text: 'new 2', other: null}];
  assert.deepEqual(newMessages(page, 'Jane Doe', 'b').map(m => m.id), ['c', 'd']);
  assert.deepEqual(newMessages(page, 'Jane Doe', '').map(m => m.id), ['c', 'd'], 'unknown last: the trailing run of theirs');
  assert.deepEqual(newMessages(page, 'Jane Doe', '').map(m => m.mine), [false, false]);
  assert.equal(newMessages([{id: 'x', from: 'Anyone', text: 't', other: true}], 'Jane', '')[0].mine, false, 'the page\'s own mark wins');
  assert.deepEqual(newMessages([{id: 'x', from: 'Jane', text: 't', other: false}], 'Jane', ''), [], 'my own message is never new');
});

test('which paths are walls', () => {
  assert.equal(wallOf('/login'), 'signed-out');
  assert.equal(wallOf('/checkpoint/lg/login-submit'), 'check');
  assert.equal(wallOf('/messaging/'), null);
});

test('a conversation that does not load ends the read as failed, never done; what was read before it is kept and it stays changed', async () => {
  const cursor = nextCursor(null, [item(1)], [], 'x');
  const r = rig({items: [item(7), item(8), item(1)], threads: {'2-T7': [{id: 'a', from: 'Person 7', text: 'x', other: true}]}});   // 2-T8 shows no message: it never loads
  const out = await r.run(cursor);
  assert.equal(out.state, 'failed');
  assert.deepEqual(out.conversations.map(c => c.thread), ['2-T7']);
  assert.deepEqual(changedSince([item(7), item(8), item(1)], out.cursor).map(i => i.thread), ['2-T8']);
});

test('a timeout: a conversation whose page answers but whose messages never show within the wait ends the read as failed, is not marked read, and is opened again next time', async () => {
  const cursor = nextCursor(null, [item(1)], [], 'x');
  let reads = 0;
  const r = rig({items: [item(5), item(1)]});   // 2-T5's page answers on every poll with no message yet: never ready
  const evaluate = r.cdp.send;
  r.cdp.send = async (method, params) => { if (method === 'Runtime.evaluate' && !params.expression.includes('function readList')) reads++; return evaluate(method, params); };
  const out = await readMessages({browser: r.browser, session: SESSION, cursor, openCdp: async () => r.cdp, now: () => NOW, pause: async () => {}, waitMs: 0, gap: () => 0});
  assert.ok(reads >= 1, 'the conversation was polled, then the wait ended');
  assert.equal(out.state, 'failed');
  assert.deepEqual(out.conversations, [], 'no empty conversation is handed on as read');
  assert.deepEqual(out.cursor.pending, ['2-T5']);
  assert.deepEqual(changedSince([item(5), item(1)], out.cursor).map(i => i.thread), ['2-T5'], 'the next read opens it again');
});

test('the read\'s own browser is killed with the net on, never closed: no tab closes, no page is left for about:blank, the guard is not detached before the kill', async () => {
  const order = [];
  const r = rig({items: [item(1)]});
  const plain = r.browser.send;
  r.browser.send = async (method, params) => { if (method === 'Target.closeTarget') order.push('close'); return plain(method, params); };
  r.browser.kill = async () => { order.push('kill'); return true; };
  const detach = r.cdp.detach;
  r.cdp.detach = async () => { order.push('detach'); return detach(); };
  const evaluate = r.cdp.send;
  r.cdp.send = async (method, params) => { if (method === 'Page.navigate' && params.url === 'about:blank') order.push('blank'); return evaluate(method, params); };
  const out = await readMessages({browser: r.browser, session: SESSION, cursor: null, openCdp: async () => r.cdp, now: () => NOW, pause: async () => {}, waitMs: 0, gap: () => 0});
  assert.equal(out.state, 'done');
  assert.deepEqual(order, ['kill', 'detach'], 'killed first; nothing closed or navigated away');
});

test('a write still paused when the read ends is failed again before the kill, and nothing detaches before the kill', async () => {
  // Why (16 Dec 2026, Linux CI, #4801): a read that ended between a write's pause and its verdict let the thread page's "mark as read" go when the session was detached.
  const order = [];
  const r = rig({items: [item(1)]});
  const send = r.cdp.send;
  let first = true;
  r.cdp.send = async (method, params) => {
    if (method === 'Fetch.failRequest') {
      order.push(`fail ${params.requestId}`);
      if (first) { first = false; return new Promise(() => {}); }   // the page's write: its verdict never arrives before the read ends
    }
    if (method === 'Page.navigate' && params.url.includes('/messaging/')) r.listeners['Fetch.requestPaused'].forEach(fn => fn({requestId: 'W1', request: {method: 'POST', url: 'https://www.linkedin.com/voyager/api/x?action=markRead'}}));   // the page's script, as it loads
    return send(method, params);
  };
  r.browser.kill = async () => { order.push('kill'); return true; };
  const detach = r.cdp.detach;
  r.cdp.detach = async () => { order.push('detach'); return detach(); };
  const out = await readMessages({browser: r.browser, session: SESSION, cursor: null, openCdp: async () => r.cdp, now: () => NOW, pause: async () => {}, waitMs: 0, gap: () => 0});
  assert.deepEqual(order, ['fail W1', 'fail W1', 'kill', 'detach'], 'the held write is failed again (seal), then the kill, then the detach');
  assert.equal(out.state, 'done', 'the seal took: the read stands');
});

test('a kill that does not work never detaches the guard: the read is failed and the failure named in the log', async () => {
  const order = [], logged = [];
  const r = rig({items: [item(1)]});
  r.browser.kill = async () => { order.push('kill'); throw new Error('no such process'); };
  const detach = r.cdp.detach;
  r.cdp.detach = async () => { order.push('detach'); return detach(); };
  const out = await readMessages({browser: r.browser, session: SESSION, cursor: null, openCdp: async () => r.cdp, now: () => NOW, pause: async () => {}, waitMs: 0, gap: () => 0,
    log: (...line) => logged.push(line)});
  assert.deepEqual(order, ['kill'], 'a detach would resume any write still paused');
  assert.equal(out.state, 'failed');
  assert.deepEqual(logged, [['linkedin-messages', 'the read did not end safely', {failed: ['kill']}]]);
  assert.ok(!JSON.stringify(logged).includes(SECRET), 'counts and names only');
});
