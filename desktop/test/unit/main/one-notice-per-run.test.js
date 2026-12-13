// A finished run is announced once: a system notification with the window behind, the window's own pop-up with it in front, never both (owner, 12 Dec 2026: one More employers run, two pop-ups).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {createAppNotify} from '../../../lib/app-notify.js';
import {notice} from '../../../lib/run-history.js';
import {setLocale} from '../../../i18n/index.js';

const locales = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'];
const read = file => fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
const scout = fields => ({id: 41, kind: 'scout', where: 'mac', ok: true, warned: true, result: '6 checked · 6 new to the search · 0 new sources', endedAt: new Date().toISOString(), ...fields});   // clock: relative — announceRuns skips a run that ended over 5 minutes ago

// What reaches the person for one run: main's toasts (macOS blocked) and the runs handed to the window.
function announced(run, {focused, DEMO = false}) {
  let rows = [];
  const sent = [];
  const app = createAppNotify({DEMO, Notification: {isSupported: () => false}, app: {}, targets: {clean: x => x},
    getStorage: () => ({settings: () => ({displayLanguage: 'en'}), readText: () => JSON.stringify(rows)}),
    toWindow: (...args) => sent.push(args), getWindow: () => ({isFocused: () => focused})});
  app.announceRuns();
  rows = [run];
  app.announceRuns(); app.announceRuns();
  return sent;
}

test('one finished run, one pop-up: the window in front gets the run, a window behind gets the notice', () => {
  const front = announced(scout(), {focused: true});
  assert.deepEqual(front.map(([channel, run]) => [channel, run.id]), [['runEnded', 41]]);
  const behind = announced(scout(), {focused: false});
  assert.deepEqual(behind.map(([channel, toast]) => [channel, toast.title]), [['toast', 'More employers finished with warnings']]);
});

test('a demo window says it itself, focused or not: never a system notification', () => {
  for (const focused of [true, false]) assert.deepEqual(announced(scout(), {focused, DEMO: true}).map(([channel]) => channel), ['runEnded']);
});

test('a preparation on this Mac has its own notice (lib/kit-handlers.js), in front too', () => {
  for (const focused of [true, false]) assert.deepEqual(announced(scout({kind: 'prepare'}), {focused}), []);
});

test('the window never announces a finished run by itself: only when the app hands it one', () => {
  const panel = read('renderer/pages/activity-panel.js');
  const poll = panel.split('export function announceRuns')[1].split('\nexport ')[0];
  assert.doesNotMatch(poll, /doneTitle/, 'the poll would be the second path for the same run');
  assert.match(read('renderer/pages/activity.js'), /onRunEnded\(announceEnded\)/);
  assert.match(read('preload.cjs'), /onRunEnded: callback => ipcRenderer\.on\('runEnded'/);
});

test('the notice reads as whole sentences and never says to open the app the person is in', () => {
  assert.equal(notice(scout()).body, '6 checked · 6 new to the search · 0 new sources. Click to see what it said.');
  assert.equal(notice(scout({result: 'Done already.'})).body, 'Done already. Click to see what it said.', 'no second full stop');
  for (const locale of locales) {
    assert.match(notice(scout(), locale).body, /0 new sources\. \S/, locale);
    for (const run of [scout(), scout({ok: false}), {id: 1, kind: 'search', ok: true, new: 1, warned: true}]) assert.doesNotMatch(notice(run, locale).body, /Jobadabra/, locale);
  }
  setLocale('en');
});

test('the macOS hint names the app the person knows, in every language', async () => {
  for (const locale of locales) assert.doesNotMatch(read(`i18n/catalogs/settings-native/${locale}.js`).split('"toastPermissionMac"')[1].split('\n')[0], /Electron/, locale);
});

test('a warned run says what warned in plain words: a count, never a host, a name or a raw error', () => {
  const lists = ['Warning: candidate source skipped: JSONDecodeError: Expecting value', 'Warning: Wikidata companies in Switzerland skipped (HTTPError: HTTP Error 500: Internal Server Error)'];
  const said = log => notice(scout({log})).body;
  const says = words => `6 checked · 6 new to the search · 0 new sources. ${words} Click to see what it said.`;
  assert.equal(said(lists.slice(0, 1)), says('1 employer list could not be read.'));
  assert.equal(said(lists), says('2 employer lists could not be read.'));
  assert.equal(said(['Warning: hiring search "nurse" in Lyon skipped: TimeoutError']), says('1 employer search did not finish.'));
  assert.equal(said(['Warning: Acme could not be checked: TypeError: x; counted as no job site we can read', 'Warning: Blue took over 2 min to check; counted as unreachable, checked again in a week']), says('2 employers could not be checked.'));
  assert.equal(said(['Warning: AI stopped: Claude Code is not signed in, 3 job(s) left for the next check']), says('The AI stopped before it finished.'));
  assert.equal(said(['Warning: pool contribution skipped: URLError: example.test']), says('1 step did not finish.'));
  assert.equal(said([]), '6 checked · 6 new to the search · 0 new sources. Click to see what it said.', 'a flag with no line gives no invented reason');
  for (const locale of locales) for (const count of [1, 2]) {
    const body = notice(scout({log: lists.slice(0, count)}), locale).body;
    assert.doesNotMatch(body, /\{|Wikidata|JSONDecode|HTTP|why[A-Z]/, locale);
  }
});

// What the app sends as the rows change, with the window behind (one array of rows per step); `running`: the press still going.
function steps(list) {
  let rows = [], running = null, settings = {displayLanguage: 'en'};
  const sent = [];
  const app = createAppNotify({DEMO: false, Notification: {isSupported: () => false}, app: {}, targets: {clean: x => x}, getRunning: () => running,
    getStorage: () => ({settings: () => settings, saveSettings: more => { settings = {...settings, ...more}; }, secret: () => '', readText: () => JSON.stringify(rows)}),
    toWindow: (...args) => sent.push(args), getWindow: () => ({isFocused: () => false})});
  app.announceRuns();
  for (const step of list) { rows = step.rows; running = step.running || null; app.announceRuns(); }
  return sent.filter(([channel]) => channel === 'toast').map(([, toast]) => toast);
}

test('one search, one pop-up: its stored row ends first, then the press (owner, 14 Dec 2026)', () => {
  const started = new Date(Date.now() - 170000).toISOString(), ended = new Date().toISOString();   // clock: relative — announceRuns skips a run that ended over 5 min ago
  const row = {id: 7, pageId: 'p', kind: 'search', where: 'mac', ok: true, warned: true, new: 92, startedAt: started, endedAt: ended};
  const own = {id: 8, kind: 'search', trigger: 'schedule', where: 'mac', ok: true, new: 92, endedByTime: true, log: [], startedAt: started, endedAt: ended};
  const said = steps([{rows: [row], running: {id: 8, kind: 'search', startedAt: started}}, {rows: [own]}]);
  assert.deepEqual(said.map(toast => toast.title), ['Scheduled job search ended at the time limit']);
  assert.equal(said[0].slot, 'run:search', 'the next search takes its place');
});

test('a search that found few jobs says so in its own pop-up, not in a second one', () => {
  const now = new Date().toISOString();   // clock: relative — as above
  const said = steps([{rows: [{id: 9, kind: 'search', trigger: 'schedule', where: 'mac', ok: true, new: 0, log: [], startedAt: now, endedAt: now}]}]);
  assert.equal(said.length, 1);
  assert.match(said[0].body, /No jobs added this time\. Click to see what would bring more\./);
});
