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
  test(`${kind} ends the read as ${verdict}, with no retry, and the session leaves the browser`, async () => {
    const r = rig(setup);
    const out = await r.run(nextCursor(null, [item(1)], [], 'x'));
    assert.equal(out.state, verdict);
    assert.equal(r.navigated.length, 1);
    const [set, clear] = r.cookieCalls();
    assert.ok(set.some(c => c.value === SECRET));
    assert.ok(clear.every(c => c.value === '' && c.expires < NOW / 1000));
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

test('the way out: the tab goes to about:blank with the guard still on, every pending verdict is settled, and only then the tab closes and the guard goes', async () => {
  const order = [], listeners = {};
  let release;
  const slowVerdict = new Promise(resolve => { release = resolve; });
  let page = 'https://www.linkedin.com/messaging/thread/2-T1/';
  const cdp = {
    on: (event, fn) => { listeners[event] = fn; },
    detach: async () => { order.push('detach'); },
    send: async (method, params = {}) => {
      if (method === 'Fetch.failRequest') { order.push('fail'); return slowVerdict; }
      if (method === 'Page.navigate') { page = params.url; order.push(`navigate ${page}`); if (page === 'about:blank') listeners['Fetch.requestPaused']({requestId: 'beacon', request: {method: 'POST'}}); return {}; }
      if (method === 'Runtime.evaluate') return {result: {value: params.expression === 'location.href' ? page : {path: '/messaging/', items: [item(1)]}}};
      return {};
    },
  };
  const browser = {
    send: async method => { if (method === 'Target.closeTarget') order.push('close'); if (method === 'Target.createTarget') return {targetId: 'T1'}; return {}; },
    targetSocket: async () => 'ws://127.0.0.1/x',
  };
  setTimeout(() => { order.push('verdict settled'); release({}); }, 20);
  const out = await readMessages({browser, session: SESSION, cursor: null, openCdp: async () => cdp, now: () => NOW, pause: async () => {}, waitMs: 0, gap: () => 0});
  const at = name => order.indexOf(name);
  assert.ok(at('navigate about:blank') >= 0 && at('fail') > at('navigate about:blank'), 'the page is left while the guard still fails its writes');
  assert.ok(at('verdict settled') < at('close'), 'the tab closes only after every verdict settled');
  assert.ok(at('close') < at('detach'), 'the guard goes last');
  assert.equal(out.blocked, 1, 'the way-out beacon was refused and counted');
});

test('a verdict that never settles never holds the way out: the tab closes, the guard goes and the session leaves the browser all the same', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout']});
  const order = [], listeners = {};
  let page = 'https://www.linkedin.com/messaging/';
  const cdp = {
    on: (event, fn) => { listeners[event] = fn; },
    detach: async () => { order.push('detach'); },
    send: async (method, params = {}) => {
      if (method === 'Fetch.failRequest') return new Promise(() => {});   // the browser never answers this one
      if (method === 'Page.navigate') { page = params.url; if (page === 'about:blank') listeners['Fetch.requestPaused']({requestId: 'stuck', request: {method: 'POST'}}); return {}; }
      if (method === 'Runtime.evaluate') return {result: {value: params.expression === 'location.href' ? page : {path: '/messaging/', items: [item(1)]}}};
      return {};
    },
  };
  const cookies = [];
  const browser = {
    send: async (method, params) => { if (method === 'Target.closeTarget') order.push('close'); if (method === 'Storage.setCookies') cookies.push(params.cookies); if (method === 'Target.createTarget') return {targetId: 'T1'}; return {}; },
    targetSocket: async () => 'ws://127.0.0.1/x',
  };
  const pause = ms => { const done = new Promise(resolve => setTimeout(resolve, ms)); t.mock.timers.tick(ms); return done; };
  const out = await readMessages({browser, session: SESSION, cursor: null, openCdp: async () => cdp, now: () => NOW, pause, waitMs: 0, gap: () => 0});
  assert.deepEqual(order, ['close', 'detach'], 'closed and detached despite the stuck verdict');
  assert.ok(cookies.at(-1).every(c => c.value === '' && c.expires < NOW / 1000), 'the session left the browser');
  assert.equal(out.state, 'done');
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
