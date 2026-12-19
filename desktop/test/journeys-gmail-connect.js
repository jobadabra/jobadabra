// A journey scenario of Settings → Gmail → Connect Gmail, loaded by unit/main/journeys.test.js (which sits at the 500-line limit): a connection that failed in the browser.
import * as terminals from '../lib/terminals.js';
import {journeyStep} from '../lib/application-journey.js';
import {createCodeOffer, gmailConnected} from '../lib/gmail-offer.js';
import {registerGmailHandlers} from '../lib/gmail-imap-handlers.js';
import {TRUTO_KEYCHAIN} from '../lib/gmail-truto.js';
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

test('scenario: Gmail Cancel during tenant setup ends the connection before opening the browser', async () => {
  const handlers = {}, links = [], opened = [];
  const tenant = Promise.withResolvers();
  registerGmailHandlers({truto: true, DEMO: false, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }},
    pipeline: {run: () => tenant.promise}, storage: {}, appLog: () => {},
    post: async url => { links.push(url); return {ok: true, url: 'https://site.test/connect'}; },
    openExternal: async url => { opened.push(url); await handlers.gmailConnectCancel(); }});
  const connecting = handlers.gmailConnect();
  assert.deepEqual(await handlers.gmailConnectCancel(), {ok: true});
  assert.deepEqual(await connecting, {ok: false, code: 'cancelled'});
  tenant.resolve({code: 0, stdout: JSON.stringify({tenant: 't'.repeat(43)})});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(links, []);
  assert.deepEqual(opened, []);
});

// Why (13 Dec 2026, #4664): the code offer read only the switched-off app password, so the job of a person connected through Truto waited with "connect Gmail".
test('scenario: Gmail connected through Truto, the site mails a code: the job does not wait for "connect Gmail"; with no Gmail it does', () => {
  const needsWith = kept => {
    terminals._reset();
    terminals.startForm({id: 'code', url: 'https://jobs.example/1', company: 'Acme'});
    const offer = createCodeOffer({tell: () => {}, park: (...args) => terminals.noteStuck(...args), connected: () => gmailConnected(service => kept[service] || '')});
    const waits = offer({session: 'code', host: 'jobs.example', email: 'sam@example.com'});
    return {waits, needs: journeyStep(terminals.get('code')).needs};
  };
  const connected = needsWith({[TRUTO_KEYCHAIN.account]: 'account-1', [TRUTO_KEYCHAIN.email]: 'sam@example.com'});
  assert.equal(connected.waits, false);
  assert.doesNotMatch(connected.needs, /connect Gmail/);
  const none = needsWith({});
  assert.equal(none.waits, true);
  assert.match(none.needs, /connect Gmail/);
});
