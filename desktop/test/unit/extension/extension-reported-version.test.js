// The owner's 0.9.13 retest (7 Nov 2026): the extension ran 0.9.756 code but checked in as 0.9.759 (its `reloadedFor` posed as its version), so the app saw "current" and never said "reload the extension".
// The app counts the extension at its manifest version; only a development copy counts as the version it reloaded for. The real server; native browser operations cut off as extension-store-id.test.js does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import {reportedVersion} from '../../../lib/extension-version.js';

registerHooks({load(url, context, next) {
  if (url === new URL('../../../lib/extension-ready.js', import.meta.url).href) return {format: 'module', shortCircuit: true, source: 'export const extensionReady = async () => ({waited: 0});'};
  if (url === new URL('../../../lib/form-tab.js', import.meta.url).href) return {format: 'module', shortCircuit: true, source: `
    export const ATS = /jobs\\.test/;
    export const openFormTab = async () => 'tab'; export const listTabs = async () => [];
    export const reloadFormTab = async () => 'no-tab';
    export const closeFormTab = () => { throw Error('no real browser'); };
    export const focusTabAt = closeFormTab; export const focusTabById = closeFormTab;
  `};
  return next(url, context);
}});

const freePort = () => new Promise(resolve => { const probe = net.createServer().listen(0, '127.0.0.1', () => { const {port} = probe.address(); probe.close(() => resolve(port)); }); });
// Why (7 Nov 2026): the port goes in the env BEFORE lib/server.js (or anything importing it) is first loaded, which reads it once; a late env sent this test's check-ins to the owner's real app on 47111.
process.env.JOBADABRA_PORT = String(await freePort());

test('a packaged copy whose reload did not take is counted at the version it runs, so the app names it old', async () => {
  const {staleExtension} = await import('../../../lib/server-env.js');
  const owner = {version: '0.9.756', reloadedFor: '0.9.759'};   // the owner's check-in: old code, a reload that changed nothing
  assert.equal(reportedVersion(owner, false), '0.9.756');
  assert.match(staleExtension(reportedVersion(owner, false), '0.9.759'), /older than this app's 0\.9\.759/, 'the stale wording the toasts and fill reports use');
  assert.equal(reportedVersion(owner, true), '0.9.759', 'a development copy keeps its base manifest and counts as the stamped version it reloaded for');
  assert.equal(reportedVersion({version: '0.9.756'}, true), '0.9.756', 'never reloaded: the manifest');
  assert.equal(reportedVersion({version: '0.9.760', reloadedFor: '0.9.759'}, true), '0.9.760', 'a manifest ahead of the reload stands');
});

test('the server counts a check-in at the reported version rule and logs which copy checked in', async () => {
  const server = await import('../../../lib/server.js');
  assert.equal(String(server.PORT), process.env.JOBADABRA_PORT, 'this test talks to its own server, never the app on 47111');
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-reported-version-')), {encrypt: s => s, decrypt: s => s});
  const running = server.start(storage, error => assert.fail(error));
  await new Promise(resolve => setTimeout(resolve, 100));
  const FOLDER = 'gpffoneapcfceflfmfgedkcfbommgcfk';   // the manifest key's ID (Load unpacked)
  const call = (url, body, token = '') => fetch(`http://127.0.0.1:${server.PORT}${url}`, {method: 'POST', body: JSON.stringify(body),
    headers: {Origin: `chrome-extension://${FOLDER}`, 'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})}});
  try {
    const {token} = await (await call('/extension/pair', {})).json();
    // This test runs in a checkout: a development copy, which counts the reload (the packaged rule is the pure test above).
    const first = await call('/extension/tabs', {urls: [], version: '0.9.756', reloadedFor: '0.9.759'}, token);
    assert.equal(first.status, 200);
    assert.equal(server.extensionSeen().version, '0.9.759');
    assert.equal(server.extensionSeen().id, FOLDER);
    await call('/extension/tabs', {urls: [], version: '0.9.756'}, token);
    assert.equal(server.extensionSeen().version, '0.9.756', 'no reload recorded: the manifest');
    // Why (13 Dec 2026, owner's card said "v0.9.795 · up to date" while Chrome ran 0.9.786): an app run from a checkout counted the STORE copy's reload too, though that reload brought the same files back.
    const STORE = 'nmbnjhmpofifgcdalfefddbiihccogoi';
    const fromStore = body => fetch(`http://127.0.0.1:${server.PORT}/extension/tabs`, {method: 'POST', body: JSON.stringify({urls: [], browser: 'store-chrome', ...body}),
      headers: {Origin: `chrome-extension://${STORE}`, 'Content-Type': 'application/json', Authorization: `Bearer ${token}`}});
    assert.equal((await fromStore({version: '0.9.786', reloadedFor: '0.9.795'})).status, 200);
    assert.deepEqual([server.extensionSeen().id, server.extensionSeen().version], [STORE, '0.9.786'], 'a store copy counts at the version it runs');
    // The answer's `latest` is what that old copy reloads for (lib/old-store-reload.js): the app's own until the store has a newer one.
    // Why (14 Dec 2026, red main on 02f43f44, '0.9.806' !== '0.9'): a checkout's version counts git's commits in the background (lib/build-state.js checkoutCommits) and reads as the plain "0.9"
    // until git answers. Git answered between this read and the last one, so the two differed: the version is read once git has answered.
    const [{whenCheckoutCommits}, {REPO}] = await Promise.all([import('../../../lib/build-state.js'), import('../../../lib/pipeline.js')]);
    await whenCheckoutCommits(REPO);
    const old = {version: '0.9.786', reloadedFor: '0.9.99999'}, app = server.latestExtension();
    assert.equal((await (await fromStore(old)).json()).latest, app, 'the store has nothing newer, as far as the app knows');
    const {createExtensionUpdate} = await import('../../../lib/extension-update.js');
    await createExtensionUpdate({readStore: async () => '0.9.795'})();   // the window's question, as the app asks it: the store's version reaches the server
    const answer = await (await fromStore(old)).json();
    assert.equal(answer.latest, '0.9.99999.1', 'asked for one more reload');
    assert.equal((await (await fromStore({...old, version: '0.9.795'})).json()).latest, app, 'a copy that updates itself hears the app\'s version');
  } finally { running?.close?.(); }
});
