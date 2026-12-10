// Settings → Gmail → Connect Gmail through Truto, the app's side (lib/gmail-truto.js): the website's link for this computer's tenant, the person's browser, the account id
// taken only from this app's own socket for the state it made, then the engine keeps it. And the IPC: status from the secret store, Cancel, Disconnect through the engine.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import {GMAIL_THROUGH_TRUTO, connectGmail, trutoState, TRUTO_KEYCHAIN} from '../../../lib/gmail-truto.js';
import {receive} from '../../../lib/oauth-handoff.js';
import {registerGmailHandlers} from '../../../lib/gmail-imap-handlers.js';

const TENANT = 't'.repeat(43);
const engine = (saved = {ok: true, email: 'sam@example.com'}) => {
  const calls = [];
  const run = async (args, input = '') => { calls.push({args, input}); return {code: 0, stdout: args[1] === 'tenant' ? JSON.stringify({tenant: TENANT}) : JSON.stringify(saved)}; };
  return {calls, run};
};
// The website's hand-off, as the consenting browser posts it to this app's socket (lib/oauth-handoff-route.js calls receive with the form body).
const consent = (state, fields) => receive('gmail-connect', new URLSearchParams({state, ...fields}));

test('connect: the website\'s link for this tenant opens in the browser; the account id from the hand-off is kept by the engine, which reads the address', async () => {
  const {calls, run} = engine();
  const posted = [];
  const post = async (url, body) => { posted.push({url, body}); return {ok: true, url: 'https://app.truto.one/connect-account?link_token=lt-1&integration=gmail'}; };
  const opened = [];
  const openExternal = async url => { opened.push(url); setImmediate(() => consent(posted[0].body.state, {integrated_account_id: 'acc-1', integration: 'gmail'})); };
  const answer = await connectGmail({run, openExternal, post, site: 'https://site.test'});
  assert.deepEqual(answer, {ok: true, email: 'sam@example.com'});
  assert.equal(posted[0].url, 'https://site.test/api/gmail/link');
  assert.equal(posted[0].body.tenant, TENANT);
  assert.deepEqual(opened, ['https://app.truto.one/connect-account?link_token=lt-1&integration=gmail']);
  assert.deepEqual(calls.at(-1), {args: ['src.sources.gmail_truto', 'save'], input: JSON.stringify({account: 'acc-1'})});
});

// Guard: privacy: an account id posted for a state this app did not make (another person's consent, a forged page) is never kept.
test('a hand-off for another state is dropped; the wait ends only by the right one, a cancel or the time limit', async () => {
  const {calls, run} = engine();
  let state = '';
  const post = async (_url, body) => { state = body.state; return {ok: true, url: 'https://app.truto.one/c'}; };
  const openExternal = async () => setImmediate(() => { assert.equal(consent('x'.repeat(43), {integrated_account_id: 'evil'}), false); consent(state, {integrated_account_id: 'acc-2'}); });
  await connectGmail({run, openExternal, post});
  assert.equal(JSON.parse(calls.at(-1).input).account, 'acc-2');
  const slow = await connectGmail({run, openExternal: async () => {}, post, timeout: 20});
  assert.deepEqual(slow, {ok: false, code: 'timeout'});
});

test('no link from the website, or a browser that will not open: a plain failure, nothing kept', async () => {
  const {calls, run} = engine();
  assert.deepEqual(await connectGmail({run, openExternal: async () => {}, post: async () => ({ok: false, error: 'not set up yet'})}), {ok: false, code: 'site', said: 'not set up yet'});
  const post = async () => ({ok: true, url: 'https://app.truto.one/c'});
  assert.deepEqual(await connectGmail({run, openExternal: async () => { throw new Error('no browser'); }, post}), {ok: false, code: 'browser'});
  assert.ok(!calls.some(call => call.args[1] === 'save'));
});

test('status comes from the secret store alone; Disconnect is the engine\'s forget (Truto first), Cancel ends the wait', async () => {
  const store = {[TRUTO_KEYCHAIN.account]: 'acc-1', [TRUTO_KEYCHAIN.email]: 'sam@example.com'};
  assert.deepEqual(trutoState(service => store[service] || ''), {connected: true, email: 'sam@example.com', via: 'truto'});
  assert.deepEqual(trutoState(() => ''), {connected: false, via: 'truto'});
  const handlers = {}, ran = [];
  const pipeline = {run: async (_storage, args) => { ran.push(args); return {code: 0, stdout: '{"ok": false, "code": "site", "said": "Truto could not be reached"}'}; }};
  registerGmailHandlers({truto: true, DEMO: false, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, pipeline, storage: {}, appLog: () => {}});
  assert.deepEqual(Object.keys(handlers).sort(), ['gmailConnect', 'gmailConnectCancel', 'gmailDisconnect', 'gmailStatus']);
  assert.deepEqual(await handlers.gmailDisconnect(), {ok: false, code: 'site'}, 'Truto unreachable: Disconnect does not say done');
  assert.deepEqual(ran[0], ['src.sources.gmail_truto', 'forget']);
  assert.deepEqual(await handlers.gmailConnectCancel(), {ok: true});
});

// Gitar on #4590: the app's switch and the engine's are two lines; read the engine's from its file so a flip of one alone fails here.
test('the app offers the Gmail route the engine reads (src/sources/gmail_route.py GMAIL_THROUGH_TRUTO)', () => {
  const engine = fs.readFileSync(new URL('../../../../src/sources/gmail_route.py', import.meta.url), 'utf8').match(/^GMAIL_THROUGH_TRUTO = (True|False)$/m);
  assert.ok(engine, 'gmail_route.py still sets GMAIL_THROUGH_TRUTO on one line');
  assert.equal(GMAIL_THROUGH_TRUTO, engine[1] === 'True');
});
