// Show in a window (lib/form-window.js, the sessionShowWindow handler): an honest visible browser on its own profile, the answers typed back with no AI,
// and the held form never lost: nothing is taken from the hidden tab until a window answers, and a hand-off that could not be read leaves the tab held.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {answered, createFormWindow, settable, typeBack, windowArguments} from '../../../lib/form-window.js';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {registerSessionHandlers} from '../../../lib/session-handlers.js';
import * as terminals from '../../../lib/terminals.js';
import {liveCard} from '../../../renderer/live-card.js';

test('a form window is honest and visible, on its own profile, with no extension', () => {
  const args = windowArguments('/p/w-1');
  assert.ok(args.includes('--user-data-dir=/p/w-1'));
  assert.ok(args.includes('--enable-automation'), 'the automation flag stays on: never disguised as a person');
  assert.ok(!args.some(arg => /headless/.test(arg)), 'a person sees it');
  assert.ok(!args.some(arg => /user-agent|load-extension|disable-blink-features/.test(arg)), 'its own user agent, no extension, no stealth');
  assert.ok(windowArguments('/p', {headless: true}).includes('--headless=new'), 'tests only');
});

test('only answered rows are typed back: never a password, a dropdown only when an answer was picked', () => {
  const rows = answered([{id: 'a', type: 'text', value: 'Ada'}, {id: 'b', type: 'text', value: ''}, {id: 'p', type: 'password', value: 'x'}, {id: 'c', type: 'checkbox', value: false},
    {id: 'd', type: 'checkbox', value: true}, {id: 's', type: 'select-one', value: '', picked: false}, {id: 't', type: 'select-one', value: 'CH', picked: true}, {type: 'text', value: 'no id'}]);
  assert.deepEqual(rows.map(row => row.id), ['a', 'd', 't']);
});

test('cookies keep only what Network.setCookies takes', () => {
  assert.deepEqual(settable([{name: 'n', value: 'v', domain: '.x.test', path: '/', secure: true, httpOnly: false, sameSite: 'Lax', expires: -1, size: 2, session: true, priority: 'Medium'}]),
    [{name: 'n', value: 'v', domain: '.x.test', path: '/', secure: true, httpOnly: false, sameSite: 'Lax'}]);
});

test('a text is typed by key input, and a page that clears it on start-up gets it again', async () => {
  const page = {first: ''}, sent = [];
  let cleared = false;
  const cdp = {send: async (method, params) => {
    sent.push(method);
    if (method === 'Input.insertText') { page.first = params.text; if (!cleared) { cleared = true; page.first = ''; } return {}; }
    const expression = params.expression;
    if (expression.includes('getElementById')) return {result: {value: page.first}};
    return {result: {value: page.first === 'Ada' ? 'set' : 'type'}};
  }};
  assert.deepEqual(await typeBack(cdp, [{id: 'first', type: 'text', value: 'Ada'}], {wait: async () => {}}), {kept: 1, of: 1});
  assert.equal(sent.filter(method => method === 'Input.insertText').length, 2);
});

test('no downloaded browser: no window, and nothing is asked of the hidden tab', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-'));
  const opened = await createFormWindow({path: name => path.join(dir, name)}, {find: () => null}).open();
  assert.equal(opened.ok, false);
  assert.ok(!fs.existsSync(path.join(dir, 'form-windows')));
});

function rig({open = {ok: true}, handed = {ok: true, handoff: {url: 'https://jobs.example.test/1'}}, moved = {ok: true, kept: 3, of: 3, files: 1}} = {}) {
  terminals._reset();
  const handlers = new Map(), calls = [];
  const opened = {...open, close: () => calls.push('window closed'), move: async () => { calls.push('moved'); return moved; }};
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, appLog() {}, here: '.', getWindow: () => null, nativeImage: {createFromPath: () => ({})}, DEMO: false,
    storage: {settings: () => ({}), path: name => name}, dialog: {}, review: {}, server: {}, claudeConsent: async () => true, apply: {}, pipeline: {},
    formWindow: () => ({open: async () => { calls.push('window opened'); return opened; }}),
    background: () => ({handOver: async (id, read, options) => {
      calls.push(`hand over ${options.reason} ${options.needed}`);
      if (handed instanceof Error) throw handed;
      if (!handed.ok) return handed;
      const ok = await options.prepare(handed.handoff);
      if (ok) calls.push('original closed');
      return {ok};
    }})});
  terminals.startForm({id: 'a', url: 'https://jobs.example.test/1', company: 'Northwind'});
  terminals.record('a').background = {mode: 'fill', state: 'ready_for_review'};
  return {act: id => handlers.get('sessionShowWindow')({}, id), calls};
}

test('the window opens before the hand-over; the session then says it is in a window', async () => {
  const r = rig();
  assert.deepEqual(await r.act('a'), {ok: true, kept: 3, of: 3});
  assert.deepEqual(r.calls, ['window opened', 'hand over opened_in_window true', 'moved', 'original closed']);
  assert.equal(terminals.get('a').stage, 'window');
});

test('a window that does not open takes nothing; a hand-off not read closes the window and keeps the form here', async () => {
  const closed = rig({open: {ok: false, error: 'no window'}});
  assert.equal((await closed.act('a')).ok, false);
  assert.deepEqual(closed.calls, ['window opened']);
  const kept = rig({handed: {ok: false}});
  assert.equal((await kept.act('a')).ok, false);
  assert.deepEqual(kept.calls, ['window opened', 'hand over opened_in_window true', 'window closed']);
  assert.notEqual(terminals.get('a').stage, 'window');
});

test('a move that fails, or a hand-over that throws, closes the window and the card never says "in a window"', async () => {
  const failed = rig({moved: {ok: false}});
  assert.equal((await failed.act('a')).ok, false);
  assert.deepEqual(failed.calls, ['window opened', 'hand over opened_in_window true', 'moved', 'window closed']);
  assert.notEqual(terminals.get('a').stage, 'window');
  const threw = rig({handed: new Error('browser gone')});
  assert.equal((await threw.act('a')).ok, false);
  assert.deepEqual(threw.calls, ['window opened', 'hand over opened_in_window true', 'window closed']);
});

test('a browser whose debugging list cannot be read is stopped, not left on screen', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-'));
  const killed = [];
  const spawn = (_exe, args) => {
    const profile = args[0].replace('--user-data-dir=', '');
    fs.writeFileSync(path.join(profile, 'DevToolsActivePort'), '9\n/devtools/browser/x');
    return {on() {}, kill: () => killed.push(profile)};
  };
  const opened = await createFormWindow({path: name => path.join(dir, name)}, {find: () => '/bin/stand-in', spawn, wait: async () => {}, fetchImpl: async () => { throw new Error('refused'); }}).open();
  assert.equal(opened.ok, false);
  assert.equal(killed.length, 1);
});

test('a destination navigation failure leaves the original held form open', async () => {
  const initial = {session: 'bg', owner: 'o1', state: 'ready_for_review'};
  const handoff = {url: 'https://jobs.example.test/h/apply', snapshot: {fields: [{id: 'name', value: 'Fixture'}]}};
  const actions = [];
  const record = {id: 'bg', url: handoff.url, background: {}};
  const controller = createBackgroundApplyController({}, {
    terminals: {record: () => record, report() {}}, config: () => ({}), log() {}, token: () => 'fixture', port: 1,
    store: {read: async () => initial, handoff: async (url, session, owner, reason, prepare) => {
      if (prepare && !await prepare()) return {ok: false};
      actions.push('manual');
      return {...initial, state: 'needs_user_handoff', manualOverride: true};
    }},
    browser: {start: async () => ({owner: 'o1'}), pageSocket: async () => 'ws://127.0.0.1:9/devtools/page/bg',
      closeSession: async () => { actions.push('original closed'); return true; }},
  });
  const read = async () => handoff;
  await assert.rejects(controller.handOver('bg', read, {reason: 'opened_in_window', needed: true, prepare: async snapshot => {
    assert.equal(snapshot, handoff);
    actions.push('navigation rejected');
    throw new Error('Page.navigate refused');
  }}), /Page.navigate refused/);
  assert.deepEqual(actions, ['navigation rejected']);

  const retried = await controller.handOver('bg', read, {reason: 'opened_in_window', needed: true, prepare: async () => {
    actions.push('destination ready');
    return true;
  }});
  assert.deepEqual(retried, {ok: true, handoff});
  assert.deepEqual(actions, ['navigation rejected', 'destination ready', 'manual', 'original closed']);
});

test('a navigation that returns an error never tries to restore answers into the destination', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-')), called = [];
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const spawn = (exe, [profile]) => {
    fs.writeFileSync(path.join(profile.slice('--user-data-dir='.length), 'DevToolsActivePort'), '9\n');
    return {on() {}, kill() {}};
  };
  const cdp = {on() {}, send: async method => {
    called.push(method);
    return method === 'Page.navigate' ? {errorText: 'fixture navigation refused'} : {};
  }};
  const window = await createFormWindow({path: name => path.join(dir, name)}, {find: () => '/bin/stand-in', spawn,
    wait: async () => {}, openCdp: async () => cdp,
    fetchImpl: async () => ({json: async () => [{type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:9/page'}]})}).open();
  assert.equal(window.ok, true);
  assert.deepEqual(await window.move({url: 'https://jobs.example.test/a', snapshot: {fields: [{id: 'name', type: 'text', value: 'Fixture'}]}}), {ok: false});
  assert.equal(called.at(-1), 'Page.navigate');
  window.close();
});

test('a pressed Submit with no confirmation is never moved', async () => {
  const r = rig();
  terminals.record('a').background = {mode: 'auto', state: 'needs_user_handoff', reason: 'submission_outcome_unknown'};
  assert.equal((await r.act('a')).ok, false);
  assert.deepEqual(r.calls, []);
});

test('the card of a form in a window draws no page and offers no Submit', () => {
  const card = liveCard({mode: 'fill', state: 'ready_for_review'}, {fields: 5, filled: 3, left: []}, {inWindow: true});
  assert.equal(card.kind, 'window');
  assert.equal(card.live, false);
  assert.equal(card.submit, null);
});
