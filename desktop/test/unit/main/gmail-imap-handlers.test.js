// Settings → Gmail's app side (lib/gmail-imap-handlers.js): the state from the secret store, the Test that hands the app password to the engine on stdin only, and Disconnect.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {GMAIL_KEYCHAIN, gmailConnect, gmailSecrets, gmailState, registerGmailHandlers} from '../../../lib/gmail-imap-handlers.js';

const PASSWORD = 'abcd efgh ijkl mnop';

test('connected only when both the address and the app password are kept', () => {
  const store = {[GMAIL_KEYCHAIN.GMAIL_ADDRESS]: 'sam@example.com', [GMAIL_KEYCHAIN.GMAIL_APP_PASSWORD]: 'abcdefghijklmnop'};
  assert.deepEqual(gmailState(service => store[service] || ''), {connected: true, email: 'sam@example.com'});
  delete store[GMAIL_KEYCHAIN.GMAIL_APP_PASSWORD];
  assert.deepEqual(gmailState(service => store[service] || ''), {connected: false});
});

test('an empty field runs nothing; an engine with no answer is a failure, not a success', async () => {
  let runs = 0;
  const run = async () => { runs++; return {code: 1, stdout: 'Traceback …'}; };
  assert.deepEqual(await gmailConnect({address: 'sam', password: PASSWORD}, run), {ok: false, code: 'missing'});
  assert.deepEqual(await gmailConnect({address: 'sam@example.com', password: ' '}, run), {ok: false, code: 'missing'});
  assert.equal(runs, 0);
  assert.deepEqual(await gmailConnect({address: 'sam@example.com', password: PASSWORD}, run), {ok: false, code: 'failed'});
});

// Guard: privacy — the app password must never reach a command line (other programs can read it), the environment or the app log.
test('the Test sends the app password on the engine\'s stdin only, and logs only the outcome', async () => {
  const handlers = {}, calls = [], logged = [];
  const pipeline = {run: async (_storage, args, _onLine, env, {onChild} = {}) => {
    let input = '';
    onChild?.({stdin: {on() {}, end(text) { input = text; }}});
    calls.push({args, env, input});
    return {code: args[1] === 'forget' ? 0 : 1, stdout: args[1] === 'forget' ? '{"ok": true}' : 'Signing in\n{"ok": false, "code": "password", "said": "[AUTHENTICATIONFAILED] Invalid credentials (Failure)"}'};
  }};
  registerGmailHandlers({truto: false, DEMO: false, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, pipeline, storage: {}, appLog: (...line) => logged.push(line)});
  const answer = await handlers.gmailConnect(null, {address: 'sam@example.com', password: PASSWORD});
  assert.deepEqual(answer, {ok: false, code: 'password', said: '[AUTHENTICATIONFAILED] Invalid credentials (Failure)'});
  assert.deepEqual(calls[0].args, ['src.sources.gmail_imap', 'check', '--save']);
  assert.deepEqual(JSON.parse(calls[0].input), {address: 'sam@example.com', password: PASSWORD});
  assert.deepEqual(calls[0].env, {});
  assert.doesNotMatch(JSON.stringify(logged), /abcd|AUTHENTICATIONFAILED/);
  assert.deepEqual(await handlers.gmailDisconnect(), {ok: true, github: false});   // no Always on: nothing in a repo
  assert.deepEqual(calls[1].args, ['src.sources.gmail_imap', 'forget']);
});

test('Always on gets the address and app password together, or nothing', () => {
  const store = {[GMAIL_KEYCHAIN.GMAIL_ADDRESS]: 'sam@example.com', [GMAIL_KEYCHAIN.GMAIL_APP_PASSWORD]: 'abcdefghijklmnop'};
  assert.deepEqual(gmailSecrets(service => store[service] || ''), {GMAIL_ADDRESS: 'sam@example.com', GMAIL_APP_PASSWORD: 'abcdefghijklmnop'});
  delete store[GMAIL_KEYCHAIN.GMAIL_ADDRESS];
  assert.deepEqual(gmailSecrets(service => store[service] || ''), {});
});

// Guard: privacy — a Gmail disconnected on this computer is forgotten in the Always on repo too, or the cloud goes on reading the mail.
test('with Always on, a saved app password goes to the repo and a Disconnect removes it there', async () => {
  const handlers = {}, sent = [], removed = [];
  const pipeline = {run: async (_storage, args, _onLine, _env, {onChild} = {}) => {
    onChild?.({stdin: {on() {}, end() {}}});
    return {code: 0, stdout: JSON.stringify(args.includes('forget') ? {ok: true} : {ok: true, email: 'sam@example.com'})};
  }};
  const github = {updateRepo: async () => { sent.push('repo'); }, removeRepoSecrets: async (_storage, names) => { removed.push(...names); return true; }};
  registerGmailHandlers({truto: false, DEMO: false, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, pipeline, storage: {}, appLog: () => {}, cloud: () => true, github});
  assert.equal((await handlers.gmailConnect({}, {address: 'sam@example.com', password: PASSWORD})).ok, true);
  assert.deepEqual(sent, ['repo']);
  assert.deepEqual(await handlers.gmailDisconnect(), {ok: true, github: true});
  assert.deepEqual(removed, ['GMAIL_ADDRESS', 'GMAIL_APP_PASSWORD']);
  github.removeRepoSecrets = async () => { throw new Error('GitHub answered 502'); };   // still in the repo: not disconnected yet
  assert.deepEqual(await handlers.gmailDisconnect(), {ok: false, code: 'failed'});
});
