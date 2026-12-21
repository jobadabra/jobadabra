// "Cancel all applications" (owner, 5 Nov 2026: in place of the header's Stop): one question, then every unfinished application goes the way its own Cancel does; a submitted one is never touched.
import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import * as terminals from '../../../lib/terminals.js';
import {startFlowHealth} from '../../../lib/flow-health.js';
import {registerSessionHandlers} from '../../../lib/session-handlers.js';
import {cancellable} from '../../../renderer/session-state.js';

const here = path.resolve(import.meta.dirname, '../../..');

function setup({choice = 0, unapply = async () => ({ok: true}), hiddenCancel = async () => ({closed: true}), whileAsked = () => {}, queueing = undefined, dismiss = async () => ({ok: true})} = {}) {
  terminals._reset();
  const handles = new Map(), calls = [], dialogs = [], logs = [], writes = {now: 0, most: 0}, settings = {};
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handles.set(name, fn)}, appLog: (area, message) => logs.push(`${area}: ${message}`),
    storage: {settings: () => settings, saveSettings: patch => Object.assign(settings, patch)}, getWindow: () => null, here, DEMO: false, nativeImage: {createFromPath: () => ({})},
    dialog: {showMessageBox: async (_window, options) => { dialogs.push(options); whileAsked(); return {response: choice}; }},
    background: () => ({queueing, cancel: async id => { calls.push(`hidden browser closes ${id}`); return hiddenCancel(id); }}),
    closeTab: async ({id}) => { calls.push(`Chrome tab closes ${id}`); return true; },
    review: {queueClose: () => {}, tabOpen: () => undefined, delivered: async () => false, tabOf: () => '', forget: () => {}, allStates: () => []},
    pipeline: {setStatus: async (_storage, url, status) => dismiss(url, status), unapply: async (_storage, url) => {
      calls.push(`back to Kit ready ${url}`);
      writes.most = Math.max(writes.most, ++writes.now);
      try { await new Promise(setImmediate); return await unapply(url); } finally { writes.now--; }   // a write that takes a turn: an overlapping one would be counted
    }}, server: {}, claudeConsent: async () => true});
  // Fictional jobs: one filling in Chrome, one queued in Jobadabra's browser, one waiting on the person, one already submitted.
  terminals.startForm({id: 'chrome', url: 'https://jobs.example.test/1', company: 'Northwind'});
  terminals.startForm({id: 'hidden', url: 'https://jobs.example.test/2', company: 'Contoso'});
  terminals.record('hidden').background = {mode: 'auto', state: 'queued'};
  terminals.startForm({id: 'waiting', url: 'https://jobs.example.test/3', company: 'Fabrikam'});
  terminals.noteStuck('waiting', 'incomplete');
  terminals.startForm({id: 'sent', url: 'https://jobs.example.test/4', company: 'Litware'});
  terminals.setOutcome('sent', 'submitted');
  // A Read with Claude session reads a job board: not an application, never cancelled with them (pages/sessions.js stillOpen).
  terminals.startForm({id: 'reading', url: 'https://jobs.example.test/board', company: 'Board read'});
  terminals.record('reading').kind = 'read';
  // Full automation pressed Submit on this one and waits for the site's reply: only that reply (or the person) settles it.
  terminals.startForm({id: 'sending', url: 'https://jobs.example.test/5', company: 'Tailspin'});
  terminals.record('sending').background = {mode: 'auto', state: 'submitting'};
  return {fillAgain: id => handles.get('sessionFillAgain')({}, id), restart: id => handles.get('sessionRestart')({}, id), cancelAll: () => handles.get('sessionsCancelAll')({}), cancel: id => handles.get('sessionCancel')({}, id), dismissJob: id => handles.get('sessionSkip')({}, id), settings, calls, dialogs, logs, writes};
}

test('one question names every unfinished application; after yes each is cancelled its own way and the submitted one stays', async () => {
  const s = setup();
  assert.deepEqual(cancellable(terminals.list()).map(item => item.id), ['chrome', 'hidden', 'waiting'], 'the button counts what the handler cancels');
  assert.deepEqual(await s.cancelAll(), {ok: true, count: 3});
  assert.equal(s.dialogs.length, 1, 'asked once, not once per application');
  assert.deepEqual([...s.settings.scheduledApply.taken].sort(), [1, 2, 3].map(n => `https://jobs.example.test/${n}`), 'no schedule sends by itself what the person just cancelled');
  assert.deepEqual([...s.settings.scheduledApply.cancelled].sort(), [1, 2, 3].map(n => `https://jobs.example.test/${n}`), 'each is marked as cancelled by the person, so Applying leaves it out (A66)');
  assert.match(s.dialogs[0].message, /all 3 applications/);
  assert.match(s.dialogs[0].detail, /Northwind[^\n]*\n[^\n]*Contoso[^\n]*\n[^\n]*Fabrikam/, 'one line per application');
  assert.doesNotMatch(s.dialogs[0].detail, /Litware|Tailspin|Board read/, 'a submitted application, one being sent, or a board read is not in the question');
  assert.match(s.dialogs[0].detail, /Nothing is submitted/);
  assert.ok(s.calls.includes('Chrome tab closes chrome') && s.calls.includes('hidden browser closes hidden'), JSON.stringify(s.calls));
  assert.ok(!s.calls.some(call => /\/4|\/5|sending|board|reading/.test(call)), 'the submitted job and the one being sent are never reset or closed');
  assert.deepEqual(terminals.list().map(item => item.id).sort(), ['reading', 'sending', 'sent']);
  assert.equal(s.writes.most, 1, 'the tabs close together; the store is written one job at a time');
});

test('"Keep them" changes nothing, and with nothing unfinished nobody is asked', async () => {
  const kept = setup({choice: 1});
  assert.deepEqual(await kept.cancelAll(), {ok: false, cancelled: true});
  assert.deepEqual(kept.calls, []);
  assert.equal(terminals.list().length, 6);
  const empty = setup();
  for (const id of ['chrome', 'hidden', 'waiting']) terminals.remove(id);
  assert.deepEqual(await empty.cancelAll(), {ok: true, count: 0});
  assert.equal(empty.dialogs.length, 0);
});

test('a store that refuses one job keeps that session and names it; the others are still cancelled', async () => {
  const s = setup({unapply: async url => (url.endsWith('/2') ? {ok: false, error: 'offline'} : {ok: true})});
  const result = await s.cancelAll();
  assert.equal(result.ok, false);
  assert.equal(result.count, 2);
  assert.match(result.error, /Contoso/);
  assert.deepEqual(terminals.list().map(item => item.id).sort(), ['hidden', 'reading', 'sending', 'sent']);
});

test('one application whose close throws is named; the others are still cancelled', async () => {
  const s = setup({hiddenCancel: async () => { throw new Error('the hidden browser did not start'); }});
  const result = await s.cancelAll();
  assert.equal(result.ok, false);
  assert.equal(result.count, 2);
  assert.match(result.error, /Contoso/);
  assert.deepEqual(terminals.list().map(item => item.id).sort(), ['hidden', 'reading', 'sending', 'sent']);
});

test('an application that was submitted, or started sending, while the question was open is left alone and not counted', async () => {
  const s = setup({whileAsked: () => { terminals.setOutcome('chrome', 'submitted'); terminals.record('hidden').background = {mode: 'auto', state: 'submitting'}; }});
  assert.deepEqual(await s.cancelAll(), {ok: true, count: 1});
  assert.ok(!s.calls.some(call => /chrome|hidden|\/1|\/2/.test(call)), JSON.stringify(s.calls));
  assert.deepEqual(terminals.list().map(item => item.id).sort(), ['chrome', 'hidden', 'reading', 'sending', 'sent']);
});

test('the single Cancel application refuses a job that is being sent: its reply settles it', async () => {
  const s = setup();
  const result = await s.cancel('sending');
  assert.equal(result.ok, false);
  assert.match(result.error, /being sent/);
  assert.equal(s.dialogs.length, 0);
  assert.ok(terminals.get('sending'));
});

// Owner, 7 Nov 2026 (Claude Desktop run, item 7): "Cancel all gives no feedback while it works. It takes about 8 seconds, with only a greyed button and the old list still showing."
// After the yes, every application being cancelled says so until its own end; the store is written one job at a time, so the rows leave one by one.
test('after the yes each application reads "cancelling" until its own end; a refused one stops saying it and stays', async () => {
  const seen = [];
  const s = setup({unapply: async url => {
    seen.push(terminals.list().filter(item => item.cancelling).map(item => item.id).sort());
    return url.endsWith('/2') ? {ok: false, error: 'offline'} : {ok: true};
  }});
  assert.deepEqual(terminals.list().filter(item => item.cancelling), [], 'nothing reads cancelling before the question is answered');
  await s.cancelAll();
  assert.deepEqual(seen[0], ['chrome', 'hidden', 'waiting'], 'all three read cancelling when the first store write starts, not only the one being written');
  assert.ok(seen.every(ids => ids.length >= 1), 'an application that has ended no longer reads cancelling');
  assert.ok(seen.at(-1).length < 3, 'the rows that have ended are gone from it');
  assert.deepEqual(terminals.list().filter(item => item.cancelling), [], 'nothing keeps saying cancelling after the call');
  assert.equal(terminals.get('hidden')?.cancelling, false, 'the refused one is back to its own state');
});

test('"Keep them" marks nothing as cancelling', async () => {
  const s = setup({choice: 1, whileAsked: () => assert.deepEqual(terminals.list().filter(item => item.cancelling), [])});
  await s.cancelAll();
  assert.deepEqual(terminals.list().filter(item => item.cancelling), []);
});

// The owner's run of 17 Dec 2026: one Cancel took 1.2-6.6 s (the store write) and the row looked unchanged until it left ("~7 s to drop a cancelled session").
test('one Cancel says "Cancelling…" on its row from the yes, like Cancel all, and leaves at its own end', async () => {
  let release;
  const seen = [];
  const {cancel} = setup({unapply: () => new Promise(resolve => { release = () => resolve({ok: true}); })});
  const done = cancel('chrome');
  for (let turn = 0; !release && turn < 50; turn++) await new Promise(setImmediate);   // until the store write has started (the question and the tab close come first)
  seen.push(terminals.get('chrome')?.cancelling);
  release();
  const result = await done;
  assert.equal(result.ok, true);
  assert.deepEqual(seen, [true], 'the row says Cancelling… while the store is written');
  assert.equal(terminals.get('chrome'), null, 'and leaves at the end');
});

test('a single Cancel the store refuses goes back to its own state', async () => {
  const {cancel} = setup({unapply: async () => ({ok: false, error: 'offline'})});
  const result = await cancel('chrome');
  assert.equal(result.ok, false);
  assert.equal(terminals.get('chrome')?.cancelling, false, 'no longer "Cancelling…"');
});

test('Cancel all while a batch is still being queued: the batch stops, a row that came while the person was asked is cancelled too, and no schedule takes its jobs', async () => {
  let stopped = 0;
  const urls = ['https://jobs.example.test/late', 'https://jobs.example.test/not-yet'];
  const s = setup({queueing: () => ({stop: () => { stopped++; }, ids: () => ['late'], urls: () => urls}), whileAsked: () => {
    assert.equal(stopped, 0, 'nothing stops before the yes');
    terminals.startForm({id: 'late', url: urls[0], company: 'Adventure Works'});
    terminals.record('late').background = {mode: 'fill', state: 'queued'};
    terminals.startForm({id: 'other', url: 'https://jobs.example.test/other', company: 'Own press'});
  }});
  assert.deepEqual(await s.cancelAll(), {ok: true, count: 4});
  assert.equal(stopped, 1);
  assert.deepEqual(terminals.list().map(item => item.id).sort(), ['other', 'reading', 'sending', 'sent'], 'an application the person started themselves meanwhile stays');
  assert.ok(urls.every(url => s.settings.scheduledApply.taken[url] || s.settings.scheduledApply.taken.includes?.(url)));
  const kept = setup({choice: 1, queueing: () => ({stop: () => { stopped++; }, ids: () => [], urls: () => urls})});
  await kept.cancelAll();
  assert.equal(stopped, 1, '"Keep them" lets the batch go on');
});

// Owner, 21 Dec 2026: "Cancelling an application, doesn't show any loading/progress state": the store takes 6-9 s, and Dismiss job said nothing meanwhile.
test('with a slow store, Dismiss job says so from the press and ignores a second press; a refusal puts the row back and says why', async () => {
  let answer;
  const s = setup({dismiss: () => new Promise(resolve => { answer = resolve; })}), marked = () => terminals.get('chrome')?.cancelling;
  const first = s.dismissJob('chrome');
  assert.equal(marked(), true, 'at once, before the store answers');
  assert.deepEqual(await s.dismissJob('chrome'), {ok: false, cancelled: true});
  assert.deepEqual(await s.cancel('chrome'), {ok: false, cancelled: true}, 'nor is it cancelled meanwhile');
  while (!answer) await new Promise(setImmediate);
  answer({ok: false, error: 'busy'});
  assert.match((await first).error, /busy/);
  assert.equal(marked(), false, 'refused: its own state again');
  answer = null;
  const again = s.dismissJob('chrome');
  while (!answer) await new Promise(setImmediate);
  answer({ok: true});
  assert.equal((await again).ok, true);
  assert.equal(terminals.get('chrome'), null, 'done: it left');
  assert.equal(s.dialogs.length, 0, 'no question');
});

test('each application cancelled or dismissed reports its own start and end, the refused one says why, one left alone or not agreed to reports nothing (Flow health)', async t => {
  const sent = [];
  startFlowHealth({storage: {readText: () => '', writeText: () => {}}, version: '0.9.80', record: (_kind, fields) => sent.push(fields), track: () => {}, setTimer: () => null, clearTimer: () => {}});
  t.after(() => startFlowHealth(null));
  const ends = () => sent.splice(0).filter(item => item.act === 'end').map(item => [item.flow, item.route, item.outcome, item.reason || ''].join(' ')).sort();
  await setup({unapply: async url => (url.endsWith('/2') ? {ok: false, error: 'offline'} : {ok: true})}).cancelAll();
  assert.deepEqual(ends(), ['cancel background failed store-refused', 'cancel chrome ok ', 'cancel chrome ok ']);
  await setup().dismissJob('hidden');
  assert.deepEqual(ends(), ['dismiss background ok ']);
  await setup({dismiss: async () => ({ok: false, error: 'offline'})}).dismissJob('chrome');
  assert.deepEqual(ends(), ['dismiss chrome failed store-refused']);
  await setup({hiddenCancel: async () => ({ok: false, why: 'sending', closed: false})}).dismissJob('hidden');
  assert.deepEqual(ends(), ['dismiss background cancelled ']);
  await setup({choice: 1}).cancel('chrome');
  await setup().cancel('sending');
  assert.deepEqual(sent, []);
});

// A63/A65 round (owner via coordinator 27, 21 Dec 2026): for the seconds an application is being cancelled, Continue, Fill it again and Open in my browser start nothing; the cancel finishes first.
test('an application that is being cancelled is not filled or reopened by a press in those seconds', async () => {
  const {fillAgain, restart, calls} = setup();
  terminals.record('hidden').cancelling = true;
  assert.deepEqual(await fillAgain('hidden'), {ok: false, cancelled: true});
  assert.deepEqual(await restart('hidden'), {ok: false, cancelled: true});
  assert.deepEqual(calls, [], 'nothing was started, stopped or written');
});
