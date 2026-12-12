// A journey scenario of Settings → Gmail → Connect Gmail, loaded by unit/main/journeys.test.js (which sits at the 500-line limit): a connection that failed in the browser.
import assert from 'node:assert/strict';
import {test} from 'node:test';

// #4601 (a tester's Connect Gmail got stuck, 11 Dec 2026): the website's failure reaches the app's own route, as the person's browser posts it.
test('scenario: Connect Gmail fails in the browser: the app stops waiting, the page says not connected, and the next try connects', async () => {
  const {connectGmail} = await import('../lib/gmail-truto.js');
  const {handleOauthHandoff} = await import('../lib/oauth-handoff-route.js');
  const states = [], pages = [], saved = [];
  const run = async (args, input = '') => {
    if (args[1] === 'save') saved.push(JSON.parse(input).account);
    return {code: 0, stdout: JSON.stringify(args[1] === 'tenant' ? {tenant: 't'.repeat(43)} : {ok: true, email: 'sam@example.com'})};
  };
  const post = async (_url, body) => { states.push(body.state); return {ok: true, url: 'https://app.truto.one/c'}; };
  const browser = fields => async () => setImmediate(() => handleOauthHandoff({method: 'POST', url: '/gmail-connect/callback'}, {writeHead: () => {}, end: html => pages.push(html)},
    Buffer.from(new URLSearchParams({state: states.at(-1), ...fields}).toString())));
  assert.deepEqual(await connectGmail({run, post, openExternal: browser({error: 'not-connected'}), timeout: 2000}), {ok: false, code: 'account'});
  assert.match(pages[0], /Not connected/);
  assert.deepEqual(saved, []);
  assert.deepEqual(await connectGmail({run, post, openExternal: browser({integrated_account_id: 'acc-1'}), timeout: 2000}), {ok: true, email: 'sam@example.com'});
  assert.match(pages[1], /Connected ✓/);
  assert.deepEqual(saved, ['acc-1']);
});
