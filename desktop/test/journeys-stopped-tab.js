// A tab the person stopped stays open in the app's eyes (owner, 10 Dec 2026, a sign-up on a job board's account site: the card said "The form tab is no longer open"
// while the tab sat on the verification-code page, and "Reopen form" found it open). Chrome's "Cancel" on the debugging bar stops everything (extension/stop.js),
// which clears the tab's fill mark and arming; the extension's tab report then left the tab out, and the app took a report without the session's tab for "closed".
// Real: extension/stop.js stopAll, extension/tab-report.js reportTabs, desktop/lib/review.js noteTabs and formStates. Stood in: Chrome's storage, tabs, debugger
// and scripting, and the app's /extension/tabs answer. No site, no app, no owner data.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../lib/review.js';

const TAB = 41, OTHER = 42, SESSION = '9fa60beb', BOOT = 'run-1', BROWSER = 'browser-1';
const CHALLENGE = 'https://auth.board.example.test/u/email-identifier/challenge?state=x';

/** The extension's modules under a fake Chrome that lives only for this test (journeys.test.js runs other scenarios in the same process). */
async function extension(t, store, reports, removed) {
  const local = {workerUrl: 'http://127.0.0.1:1', token: 't', browserId: BROWSER};
  const tabs = [{id: TAB, url: `${CHALLENGE}#jobpilotto-fill=${SESSION}`}, {id: OTHER, url: 'https://news.example.test/'}];
  const saved = {chrome: globalThis.chrome, fetch: globalThis.fetch};
  globalThis.chrome = {
    runtime: {getManifest: () => ({version: 'scenario'}), sendMessage: async () => {}, onMessage: {addListener() {}}, onInstalled: {addListener() {}}, onStartup: {addListener() {}}, id: 'x'},
    storage: {
      local: {get: async keys => (keys == null ? {...local} : Object.fromEntries([].concat(keys).filter(key => key in local).map(key => [key, local[key]]))), set: async items => { Object.assign(local, items); }, remove: async () => {}},
      session: {get: async keys => (keys == null ? {...store} : Object.fromEntries([].concat(keys).filter(key => key in store).map(key => [key, store[key]]))), set: async items => { Object.assign(store, items); }, remove: async keys => { for (const key of [].concat(keys)) delete store[key]; }},
    },
    tabs: {query: async ({url} = {}) => (url ? [] : tabs.map(tab => ({...tab}))),   /* no tab is on a listed job site: only the extension's own memory can name them */ get: async id => tabs.find(tab => tab.id === id) || Promise.reject(new Error('no tab')), sendMessage: async () => ({stopped: true}), onRemoved: {addListener(fn) { removed.push(async id => { tabs.splice(tabs.findIndex(tab => tab.id === id), 1); await fn(id); }); }}, onUpdated: {addListener() {}}},
    debugger: {getTargets: async () => [], detach: async () => {}, onDetach: {addListener() {}}},
    scripting: {executeScript: async ({func, args}) => { if (func?.name === 'stoppedPage') tabs[0].url = CHALLENGE; return [{result: args ? true : null}]; }},
    action: {setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {}, setTitle: async () => {}},
    alarms: {create() {}, get: async () => ({name: 'kept'}), onAlarm: {addListener() {}}},
    webNavigation: new Proxy({}, {get: () => ({addListener() {}})}),   // every navigation event: listened to, never fired here
  };
  globalThis.fetch = async (url, init) => {
    if (new URL(url).pathname === '/extension/tabs') reports.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ok: true}), {status: 200, headers: {'content-type': 'application/json'}});
  };
  t.after(() => { globalThis.chrome = saved.chrome; globalThis.fetch = saved.fetch; });
  const [{stopAll}, {createTabReport}] = await Promise.all([import('../../extension/stop.js'), import('../../extension/tab-report.js')]);
  const reporter = createTabReport({WORKER: 'scenario', bootId: async () => BOOT, fillsNow: new Set(), reportCorrections: () => {}, newer: () => false, keepMemory: async () => {}, armedLogged: new Set(), started: new Set()});
  return {stopAll, reporter};
}

test('J-stopped: Cancel on Chrome\'s debugging bar stops the fill, and the app still sees the session\'s open tab as open (never "The form tab is no longer open")', async t => {
  review._reset();
  const store = {[`armed:${TAB}`]: true, [`session:${TAB}`]: SESSION, [`job:${TAB}`]: 'https://www.board.example.test/jobs/1', boot: BOOT};
  const reports = [], removed = [];
  const {stopAll, reporter} = await extension(t, store, reports, removed);
  await reporter.reportTabs();
  review.noteTabs(reports.at(-1), new Set([SESSION]));
  assert.deepEqual(review.formStates([SESSION]), {ids: [SESSION], unsure: []}, 'before the Stop: the session\'s tab is open');

  await stopAll('Cancel on Chrome\'s debugging bar', 'browser');
  assert.equal(store[`armed:${TAB}`], undefined, 'the Stop still clears the tab\'s arming: nothing acts on it any more');
  await reporter.reportTabs();
  assert.ok(reports.at(-1).ids.includes(TAB), `the stopped tab is still in the report of open tabs: ${JSON.stringify(reports.at(-1).ids)}`);
  assert.ok(!reports.at(-1).ids.includes(OTHER), 'a tab the app never opened is still left out');
  review.noteTabs(reports.at(-1), new Set([SESSION]));
  assert.deepEqual(review.formStates([SESSION]), {ids: [SESSION], unsure: []}, 'after the Stop: still open, as Chrome shows it');

  for (const close of removed) await close(TAB);   // the person closes the stopped tab: now it IS closed
  await reporter.reportTabs();
  assert.ok(!reports.at(-1).ids.includes(TAB), 'a closed tab leaves the report');
  assert.equal(store[`stoppedTab:${TAB}`], undefined, 'and its stopped mark goes with it, so a reused id is never "open"');
  review.noteTabs(reports.at(-1), new Set([SESSION]));
  assert.deepEqual(review.formStates([SESSION]), {ids: [], unsure: []}, 'the app says closed only now');
});
