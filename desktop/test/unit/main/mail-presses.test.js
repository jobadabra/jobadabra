// Guard: data — a Done or Dismiss pressed in an e-mail is written once into the person's own data (lib/mail-presses.js), never lost while the write fails, never asked for without an address.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {BUTTONS, writeFocusPress} from '../../../shared/app-core/index.js';
import {applyPresses, registerMailPresses} from '../../../lib/mail-presses.js';

const KEY = 'JPF1.install-0001-abcd.tok', PAGE = 'a'.repeat(32);
const store = (more = {}) => { const mine = {notifyEmail: 'ana@example.com', ...more}; return {settings: () => mine, saveSettings: patch => Object.assign(mine, patch), secret: name => (name === 'JOBADABRA_TRIAL_KEY' ? KEY : '')}; };
const site = (presses, {confirm = true} = {}) => {
  const calls = [];
  return {calls, fetcher: async (url, init = {}) => {
    calls.push({path: new URL(url).pathname, key: init.headers['x-api-key'], ids: init.body && JSON.parse(init.body).ids});
    if (url.endsWith('/applied')) { if (!confirm) throw new Error('offline'); return Response.json({ok: true}); }
    return Response.json({ok: true, presses});
  }};
};
const press = (id, what, page = PAGE) => ({id, what, page, at: '2026-12-13T10:00:00Z'});

test('every press is written as its Telegram button would be, then confirmed with the app\'s own key', async () => {
  const wrote = [], s = site(['done', 'drop', 'req', 'skip', 'rev', 'not', 'hide'].map((what, n) => press(n + 1, what)));
  const done = await applyPresses(store(), {fetcher: s.fetcher, write: async given => { wrote.push(given.what); }});
  assert.deepEqual(wrote, ['done', 'drop', 'req', 'skip', 'rev', 'not', 'hide']);
  assert.equal(done, 7);
  assert.deepEqual(s.calls, [{path: '/api/mail/presses', key: KEY, ids: undefined}, {path: '/api/mail/presses/applied', key: KEY, ids: [1, 2, 3, 4, 5, 6, 7]}]);
});

test('a write that fails is tried again; one that no longer fits, or that nobody could have pressed, is confirmed and dropped', async () => {
  const s = site([press(1, 'done'), press(2, 'req'), press(3, 'drop', '../x'), press(4, 'rm')]), tried = [];
  await applyPresses(store(), {fetcher: s.fetcher, write: async ({what}) => { tried.push(what); throw new Error(what === 'req' ? 'Feedback was already requested or received.' : 'Notion page read failed: 503'); }});
  assert.deepEqual(tried, ['done', 'req']);
  assert.deepEqual(s.calls.at(-1).ids, [2, 3, 4]);
});

test('written but not confirmed (offline): the next look confirms it and does not write it twice', async () => {
  const mine = store(), wrote = [], write = async ({what}) => { wrote.push(what); };
  await applyPresses(mine, {fetcher: site([press(7, 'done')], {confirm: false}).fetcher, write});
  const s = site([press(7, 'done')]);
  await applyPresses(mine, {fetcher: s.fetcher, write});
  assert.deepEqual(wrote, ['done']);
  assert.deepEqual(s.calls.at(-1).ids, [7]);
  assert.deepEqual(mine.settings().mailPressesWritten, []);
});

test('no address, no key, demo mode: the site is never asked; offline: nothing throws', async () => {
  const s = site([press(1, 'done')]), write = async () => assert.fail('wrote');
  await applyPresses(store({notifyEmail: ''}), {fetcher: s.fetcher, write});
  await applyPresses({...store(), secret: () => ''}, {fetcher: s.fetcher, write});
  let timers = 0;
  registerMailPresses({DEMO: true, storage: store(), every: () => { timers++; }, after: () => { timers++; }});
  assert.deepEqual([s.calls.length, timers], [0, 0]);
  assert.equal(await applyPresses(store(), {fetcher: async () => { throw new Error('offline'); }, write}), 0);
});

test('it looks shortly after the start and then every five minutes, one look at a time', async () => {
  const waits = [], runs = [];
  let release, looks = 0;
  registerMailPresses({DEMO: false, storage: store(), after: (run, ms) => { waits.push(ms); runs.push(run); }, every: (run, ms) => { waits.push(ms); runs.push(run); },
    look: () => { looks++; return new Promise(resolve => { release = resolve; }); }});
  assert.deepEqual(waits, [20_000, 300_000]);
  const first = runs[0](); runs[1]();
  assert.equal(looks, 1, 'a slow look is not doubled: two at once would write one press twice');
  release(); await first; runs[1]();
  assert.equal(looks, 2);
});

test('each button the engine puts in a mail has its write, and the data says it came from an e-mail', async () => {
  const engine = readFileSync(new URL('../../../../src/focus_cards.py', import.meta.url), 'utf8');
  const kinds = new Set([...engine.matchAll(/'f([a-z]{3,4})'/g)].map(found => (found[1] === 'ask' ? 'drop' : found[1])));   // the website's page is the second tap: an offer's press comes as 'drop'
  const daily = readFileSync(new URL('../../../lib/daily-parts.js', import.meta.url), 'utf8');   // the daily message's own two: an e-mail's item
  for (const [, kind] of daily.matchAll(/'(not|hide)'/g)) kinds.add(kind);
  assert.deepEqual([...kinds].sort(), [...BUTTONS].sort());
  const saved = [], keep = name => async (...args) => { saved.push([name, ...args.slice(1)]); };
  const env = {PRESSED_IN: 'E-mail', store: {replied: keep('replied'), recordOutcome: keep('outcome'), feedback: keep('feedback')}};
  for (const what of ['done', 'drop', 'req', 'skip', 'rev']) await writeFocusPress(env, {what, page: PAGE});
  const placed = [];
  for (const what of ['not', 'hide']) await writeFocusPress({...env, placeEmail: async (...given) => { placed.push(given); }}, {what, page: PAGE});
  assert.deepEqual(placed, [[PAGE, 'none'], [PAGE, 'hide']]);
  assert.deepEqual(saved, [['replied', 'You answered (marked done in an e-mail)', 'E-mail'], ['outcome', 'Withdrawn', 'E-mail'], ['feedback', 'request'], ['feedback', 'skip'], ['feedback', 'review']]);
});
