// Settings → Gmail → Connect Gmail through Truto, the app's side (lib/gmail-truto.js): the website's link for this computer's tenant, the person's browser, the account id
// taken only from this app's own socket for the state it made, then the engine keeps it. And the IPC: status from the secret store, Cancel, Disconnect through the engine.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import {GMAIL_THROUGH_TRUTO, READ_CALENDAR, cancel, connectGmail, trutoSecrets, trutoState, TRUTO_KEYCHAIN} from '../../../lib/gmail-truto.js';
import {receive} from '../../../lib/oauth-handoff.js';
import {alwaysOnMailSecrets, registerGmailHandlers} from '../../../lib/gmail-imap-handlers.js';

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

test('cancelling while the website prepares a link ignores the late reply', async () => {
  const {run} = engine();
  const posted = Promise.withResolvers(), link = Promise.withResolvers();
  const opened = [];
  const connecting = connectGmail({run, post: () => { posted.resolve(); return link.promise; },
    openExternal: async url => opened.push(url), timeout: 100});
  await posted.promise;
  cancel();
  assert.deepEqual(await connecting, {ok: false, code: 'cancelled'});
  link.resolve({ok: true, url: 'https://site.test/connect'});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(opened, []);
});

test('a connection that failed in the browser ends the wait at once with its own words (code account), nothing kept', async () => {
  const {calls, run} = engine();
  let state = '';
  const post = async (_url, body) => { state = body.state; return {ok: true, url: 'https://app.truto.one/c'}; };
  assert.deepEqual(await connectGmail({run, openExternal: async () => setImmediate(() => consent(state, {error: 'access_denied'})), post, timeout: 2000}), {ok: false, code: 'account'});
  assert.ok(!calls.some(call => call.args[1] === 'save'));
});

// "Open the page again" (renderer/pages/gmail-imap.js) starts over: the first wait ends without a connection, the second takes the answer.
test('connecting again while one waits: a new page opens, and only its answer is kept', async () => {
  const {calls, run} = engine();
  const states = [];
  const post = async (_url, body) => { states.push(body.state); return {ok: true, url: 'https://app.truto.one/c'}; };
  let opened;
  const first = new Promise(resolve => { opened = resolve; });
  const lost = connectGmail({run, openExternal: async () => opened(), post});   // the tab was closed or never showed: nothing comes back
  await first;
  const again = connectGmail({run, openExternal: async () => setImmediate(() => consent(states[1], {integrated_account_id: 'acc-9'})), post});
  assert.equal((await lost).ok, false);
  assert.deepEqual(await again, {ok: true, email: 'sam@example.com'});
  assert.deepEqual(calls.filter(call => call.args[1] === 'save').map(call => JSON.parse(call.input).account), ['acc-9']);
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
  assert.deepEqual(Object.keys(handlers).sort(), ['gmailConnect', 'gmailConnectCancel', 'gmailDisconnect', 'gmailStatus', 'gmailTest']);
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

// Guard: privacy — Always on reads Gmail from the person's own GitHub repo: it gets the Truto connection (not the switched-off app password), and Disconnect
// removes it there too (plan 6/6).
test('Always on gets the Truto connection; Connect sends it to the repo and Disconnect removes it there', async () => {
  const store = {'jobadabra.gmail.truto-tenant': 't'.repeat(43), 'jobadabra.gmail.truto-account': 'acc-1', 'jobadabra.gmail.address': 'old@example.com', 'jobadabra.gmail.app-password': 'p'};
  const read = service => store[service] || '';
  assert.deepEqual(trutoSecrets(read), {GMAIL_TRUTO_TENANT: 't'.repeat(43), GMAIL_TRUTO_ACCOUNT: 'acc-1'});
  assert.deepEqual(trutoSecrets(() => ''), {});
  const sent = alwaysOnMailSecrets(read, true);
  assert.equal(sent.GMAIL_TRUTO_ACCOUNT, 'acc-1');
  assert.ok(!('GMAIL_APP_PASSWORD' in sent), 'the switched-off app password is not sent while Truto is the route');
  assert.equal(alwaysOnMailSecrets(read, false).GMAIL_APP_PASSWORD, 'p', 'the kept route sends its own when switched back on');

  const handlers = {}, github = {updated: 0, removed: [], updateRepo: async () => { github.updated += 1; }, removeRepoSecrets: async (_s, names) => { github.removed.push(...names); return true; }};
  const pipeline = {run: async (_storage, args) => ({code: 0, stdout: args[1] === 'forget' ? '{"ok": true}' : ''})};
  registerGmailHandlers({truto: true, DEMO: false, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, pipeline, storage: {}, appLog: () => {}, cloud: () => true, github});
  assert.deepEqual(await handlers.gmailDisconnect(), {ok: true, github: true});
  assert.deepEqual(github.removed.sort(), ['GMAIL_TRUTO_ACCOUNT', 'GMAIL_TRUTO_TENANT']);
});

// Guard: privacy — the copy left in a repo after a failed removal reads nothing (Truto's connection is already gone), so Disconnect still says done; the
// failure is logged for the person's Recent activity (Gitar on #4592).
test('Disconnect: a failed removal from the repo is logged and Disconnect still says done', async () => {
  const handlers = {}, logged = [];
  const github = {updateRepo: async () => {}, removeRepoSecrets: async () => { throw new Error('GitHub answered 502'); }};
  const pipeline = {run: async () => ({code: 0, stdout: '{"ok": true}'})};
  registerGmailHandlers({truto: true, DEMO: false, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, pipeline, storage: {}, appLog: (...line) => logged.push(line), cloud: () => true, github});
  assert.deepEqual(await handlers.gmailDisconnect(), {ok: true, github: false});
  assert.ok(logged.some(([area, what, data]) => area === 'connections' && what === 'Gmail secrets not removed from GitHub' && /502/.test(data.error)));
  const truto = {run: async () => ({code: 0, stdout: '{"ok": false, "code": "site"}'})}, removed = [];
  registerGmailHandlers({truto: true, DEMO: false, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, pipeline: truto, storage: {}, appLog: () => {}, cloud: () => true,
    github: {removeRepoSecrets: async (_s, names) => { removed.push(...names); return true; }}});
  assert.deepEqual(await handlers.gmailDisconnect(), {ok: false, code: 'site'});
  assert.deepEqual(removed, [], 'Truto not reached: the repo keeps its copy, as this Mac keeps its items');
});

// 11 Dec 2026: Truto answered 403 ("Delete connections" off in the environment) and the card said "Truto could not be reached. Try again in a minute",
// which hid the cause and promised that waiting helps. A refusal reaches the card as 'refused' and has its own words, in every language.
test('Disconnect refused by Truto reaches the card as refused, with its own words', async () => {
  const handlers = {};
  const pipeline = {run: async () => ({code: 0, stdout: '{"ok": false, "code": "refused", "said": "Truto refused to remove the access"}'})};
  registerGmailHandlers({truto: true, DEMO: false, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, pipeline, storage: {}, appLog: () => {}});
  assert.deepEqual(await handlers.gmailDisconnect(), {ok: false, code: 'refused'});
  const {disconnectWords} = await import('../../../renderer/gmail-imap-words.js');
  assert.match(disconnectWords({ok: false, code: 'refused'}, 'pagesGmailTruto', true), /^Gmail could not be disconnected: Truto refused/);
  assert.match(disconnectWords({ok: false, code: 'site'}, 'pagesGmailTruto', true), /could not be reached/);
  assert.match(disconnectWords({ok: true}, 'pagesGmailTruto', true), /^Gmail is disconnected/);
  assert.doesNotMatch(disconnectWords({ok: false, code: 'refused'}, 'pagesGmailImap', false), /Truto refused/, 'the app-password card has no Truto');
  const {messages} = await import('../../../i18n/catalogs/pages/gmail-truto.js');
  for (const [locale, lines] of Object.entries(messages)) {
    assert.ok(lines.disconnectRefused?.includes('myaccount.google.com/permissions'), locale);
    assert.doesNotMatch(lines.disconnectRefused, /minute/i, `${locale}: waiting does not help a refusal`);
  }
});

// Owner, 12 Dec 2026: "can we have a test button?" Test runs the engine's test (the address, then the last 7 days' mail); the card says how many, or why not.
test('Test: the engine\'s read reaches the card as a count, and each failure as its own words', async () => {
  const handlers = {}, ran = [];
  let stdout = '{"ok": true, "email": "sam@example.com", "recent": 12, "more": false}';
  const pipeline = {run: async (_storage, args) => { ran.push(args); return {code: 0, stdout}; }};
  registerGmailHandlers({truto: true, DEMO: false, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, pipeline, storage: {}, appLog: () => {}});
  assert.deepEqual(await handlers.gmailTest(), {ok: true, email: 'sam@example.com', recent: 12, more: false});
  assert.deepEqual(ran[0], ['src.sources.gmail_truto', 'test']);
  stdout = '{"ok": false, "code": "account", "said": "gone"}';
  assert.deepEqual(await handlers.gmailTest(), {ok: false, code: 'account'});
  const {trutoTestWords} = await import('../../../renderer/gmail-imap-words.js');
  assert.equal(trutoTestWords({ok: true, email: 'sam@example.com', recent: 12}), 'Gmail works: read 12 emails from the last 7 days, as sam@example.com.');
  assert.match(trutoTestWords({ok: true, email: 'sam@example.com', recent: 50, more: false}), /read 50 emails/, 'exactly one page: no "+"');
  assert.match(trutoTestWords({ok: true, email: 'sam@example.com', recent: 50, more: true}), /read 50\+ emails/);
  assert.match(trutoTestWords({ok: true, email: 'sam@example.com', recent: 0}), /no email in the last 7 days/);
  assert.match(trutoTestWords({ok: false, code: 'account'}), /connection is gone/);
  assert.match(trutoTestWords({ok: false, code: 'site'}), /could not be reached/);
  assert.match(trutoTestWords({ok: false, code: 'http'}), /^Gmail could not be read\. Try again/);
});

// Gitar on #4607: every new action is in ⌘K. Test Gmail is offered once Gmail is connected through Truto (pages/gmail-offer.js opens the card and presses Test).
test('⌘K offers Test Gmail once connected through Truto, Connect Gmail before', async () => {
  const {gmailCommands} = await import('../../../renderer/gmail-offer-words.js');
  const actions = view => gmailCommands(view).map(each => [each.label, each.action]);
  assert.deepEqual(actions({loaded: true, connected: false, truto: true}), [['Connect Gmail', 'connect']]);
  assert.deepEqual(actions({loaded: true, connected: true, truto: true}), [['Test Gmail', 'test']]);
  assert.deepEqual(actions({loaded: true, connected: true, truto: false}), [], 'the app-password card has no Test');
  assert.deepEqual(actions({loaded: false}), []);
});

// Owner, 12 Dec 2026: "There is no point to have 2 different integrations" → "Gmail only (Recommended)". The calendar switch has three copies (engine, app,
// window); a flip of one alone fails here. Off, Always on sends Truto's connection and no Google sign-in.
test('Calendar off: the engine, the app and the window agree, and Always on sends no Google sign-in', () => {
  const engine = fs.readFileSync(new URL('../../../../src/sources/gmail_route.py', import.meta.url), 'utf8').match(/^READ_CALENDAR = (True|False)$/m);
  const window = fs.readFileSync(new URL('../../../renderer/pages/services-list.js', import.meta.url), 'utf8').match(/^export const READ_CALENDAR = (true|false);$/m);
  assert.ok(engine && window, 'each copy is one line');
  assert.equal(engine[1] === 'True', READ_CALENDAR);
  assert.equal(window[1] === 'true', READ_CALENDAR);
  assert.equal(READ_CALENDAR, false);
  const store = {[TRUTO_KEYCHAIN.account]: 'acc-1', 'jobadabra.gmail.truto-tenant': 't'.repeat(43)};
  const sent = alwaysOnMailSecrets(service => store[service] || '', true, false);
  assert.deepEqual(Object.keys(sent).filter(name => name.startsWith('GOOGLE_')), [], 'no Google sign-in goes to the repo');
});
