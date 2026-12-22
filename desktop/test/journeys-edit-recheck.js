// Scenario (A165, owner 22 Dec 2026: "clicking 'I consent' on the live preview doesn't change the state"): the panel re-checks the form once after the person's own edit on a page that waits for them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';

globalThis.window = {};
await import('../../extension/panel-recheck.js');
const recheck = globalThis.window.__jobadabraRecheckAfterEdit;

function setup({waiting = true, busy = false} = {}) {
  const state = {waiting, busy, runs: 0, due: null, cleared: 0, now: 100000};
  const timers = {set: (fn, ms) => { state.due = {fn, ms}; return 1; }, clear: () => { state.cleared++; state.due = null; }};
  const listen = recheck({run: () => { state.runs++; }, waiting: () => state.waiting, busy: () => state.busy, inBox: () => !!state.inBox, menuOpen: () => !!state.menu, ours: () => !!state.ours, now: () => state.now, timers});
  const edit = ({type = 'change', ...rest}) => listen({type, ...rest});
  return {state, edit, listen, fire: () => { const due = state.due; state.due = null; due?.fn(); }};
}

test("scenario: a person's edit on a page that waits for them is judged once, 4 s after they last touched it", () => {
  const {state, edit, fire} = setup();
  edit({isTrusted: true}); edit({isTrusted: true});
  assert.equal(state.due.ms, 4000);
  assert.equal(state.cleared, 2, 'each edit moves the wait');
  fire();
  assert.equal(state.runs, 1);
});

test("scenario: the page's own scripted change, a page that does not wait, a running fill and a Stop never re-check", () => {
  const scripted = setup(); scripted.edit({isTrusted: false}); assert.equal(scripted.state.due, null);
  const notWaiting = setup({waiting: false}); notWaiting.edit({isTrusted: true}); assert.equal(notWaiting.state.due, null);
  const busy = setup({busy: true}); busy.edit({isTrusted: true}); assert.equal(busy.state.due, null);
  const late = setup(); late.edit({isTrusted: true}); late.state.busy = true; late.fire(); assert.equal(late.state.runs, 0, 'a fill that began in the wait is not doubled');
});

test('scenario (A176): while the person is still in the page nothing is judged: a key, press or scroll moves the wait, and a focused box or open menu holds it', () => {
  const {state, edit, fire} = setup();
  for (const type of ['keydown', 'pointerdown', 'wheel', 'scroll']) edit({isTrusted: true, type});
  assert.equal(state.due, null, 'looking at the page starts nothing');
  edit({isTrusted: true});
  for (const type of ['keydown', 'pointerdown', 'wheel', 'scroll']) edit({isTrusted: true, type});
  assert.equal(state.cleared, 5, 'each moved the wait');
  state.menu = true; state.now += 30000; fire();
  assert.equal(state.runs, 0, 'an open menu holds (for a minute of nothing at most)');
  state.menu = false; fire();
  assert.equal(state.runs, 1);
});

test('scenario (A176): an idle box with the cursor holds the judgment 15 s, not 4; leaving it later judges again', () => {
  const {state, edit, fire} = setup();
  state.inBox = true; edit({isTrusted: true, type: 'input'});
  state.now += 4000; fire();
  assert.equal(state.runs, 0);
  assert.equal(state.due.ms, 11000, 'the rest of the 15 s');
  state.now += 11000; fire();
  assert.equal(state.runs, 1, 'judged with the cursor still there: the count updates');
  state.inBox = false; edit({isTrusted: true, type: 'focusout'});
  assert.equal(state.due.ms, 4000);
  state.now += 4000; fire();
  assert.equal(state.runs, 2, 'and again once they left, so it can go on');
  edit({isTrusted: true, type: 'focusout'});
  assert.equal(state.due, null, 'leaving a box with nothing owed starts nothing');
});

test("scenario (A176): an option picked from a page's own menu counts, another click does not, nor the extension's own input", () => {
  const picked = setup(); picked.edit({isTrusted: true, type: 'click', target: {closest: () => ({})}}); assert.ok(picked.state.due);
  const elsewhere = setup(); elsewhere.edit({isTrusted: true, type: 'click', target: {closest: () => null}}); assert.equal(elsewhere.state.due, null);
  const driver = setup(); driver.state.ours = true; driver.edit({isTrusted: true}); assert.equal(driver.state.due, null);
});

test('scenario: review.js feeds the re-check what the person did: waiting state, the busy rule and both capture listeners', () => {
  const review = fs.readFileSync(new URL('../../extension/review.js', import.meta.url), 'utf8');
  assert.match(review, /waitsForPerson = handed;/, 'the panel records that the page waits for the person');
  assert.match(review, /__jobadabraRecheckAfterEdit\?\.\(\{run: \(\) => recheck\(\), waiting: \(\) => waitsForPerson, busy: \(\) => filling \|\| stopped\}\)/, 'it runs Check again (fill), never during a fill or after Stop');
  assert.match(review, /for \(const kind of afterEdit\?\.events \|\| \[\]\) document\.addEventListener\(kind, afterEdit, \{capture: true, passive: true\}\);/);
  const worker = fs.readFileSync(new URL('../../extension/messages-panel.js', import.meta.url), 'utf8');
  const check = worker.slice(worker.indexOf('function recheckAfterEdit'), worker.indexOf('export function createPanelMessages'));
  assert.match(worker, /message\?\.type === 'panelCheck' && sender\.tab \? recheckAfterEdit\(sender\.tab, reply\)/);
  assert.match(check, /judgePage\(tab, undefined, \{quiet: true\}\)/, 'no cover over the page while they are in it');
  assert.doesNotMatch(check, /fillOpenedTab|startTab|forgetAI/, "the re-check never fills, and is not the person's press");
  assert.ok(fs.readFileSync(new URL('../../extension/panel-files.js', import.meta.url), 'utf8').includes("'panel-recheck.js'"), 'the helper is injected before review.js');
});

test("scenario: the default timers are called the way a window needs (never as methods of another object)", async () => {
  const real = {set: globalThis.setTimeout, clear: globalThis.clearTimeout}, calls = [];
  const strict = name => function (...args) { if (this !== undefined && this !== globalThis) throw new TypeError(`Illegal invocation: ${name}`); calls.push(name); return real[name === 'setTimeout' ? 'set' : 'clear'](...args); };
  globalThis.setTimeout = strict('setTimeout'); globalThis.clearTimeout = strict('clearTimeout');
  try {
    let runs = 0;
    const edit = recheck({run: () => { runs++; }, waiting: () => true, busy: () => false, inBox: () => false, menuOpen: () => false, ours: () => false, wait: 5});
    edit({isTrusted: true, type: 'change'}); edit({isTrusted: true, type: 'change'});
    await new Promise(done => real.set(done, 30));
    assert.equal(runs, 1);
    assert.deepEqual(calls.slice(0, 4), ['clearTimeout', 'setTimeout', 'clearTimeout', 'setTimeout']);
  } finally { globalThis.setTimeout = real.set; globalThis.clearTimeout = real.clear; }
});

test('scenario (A176): a part of the page that stays expanded holds the judgment for a minute of nothing, not for good', () => {
  const {state, edit, fire} = setup();
  state.menu = true; edit({isTrusted: true, type: 'input'});
  state.now += 59000; fire();
  assert.equal(state.runs, 0);
  state.now += 1000; fire();
  assert.equal(state.runs, 1);
});

test('scenario (A176): only an app that cannot be reached is said on the panel; a busy AI is asked once more, silently', async () => {
  const {readFile} = await import('node:fs/promises');
  const source = name => readFile(new URL(`../../extension/${name}`, import.meta.url), 'utf8');
  assert.match(await source('form-ready.js'), /catch\(error => \{ down = !error\?\.status; return null; \}\)/);
  assert.match(await source('messages-panel.js'), /down: !ok && appUnreached\(tab\.id\)/);
  const review = await source('review.js');
  const body = review.slice(review.indexOf('let saidDown'), review.indexOf('const afterEdit'));
  const run = async replies => {
    const said = [], note = {hidden: true}, asked = [], timers = [];
    const recheck = new Function('send', 'note', 'APP_DOWN', '$', 'NOTE', 'setTimeout', 'waitsForPerson', 'filling', 'stopped', `${body}; return recheck;`)(
      async () => { asked.push(1); const reply = replies.shift(); if (reply === 'lost') throw new Error('port closed'); return reply; }, text => { said.push(text); note.hidden = false; }, () => 'down', () => note, '.note', fn => timers.push(fn), true, false, false);
    await recheck();
    while (timers.length) { timers.shift()(); await new Promise(resolve => setImmediate(resolve)); }
    return {said, asked: asked.length, note, recheck};
  };
  assert.deepEqual((({said, asked}) => ({said, asked}))(await run([{ok: false}, {ok: false}])), {said: [], asked: 2}, 'busy: one more try, no words');
  const lost = await run(['lost']);
  assert.deepEqual([lost.said, lost.asked], [['down'], 1], 'the message itself failing is said too');
  const down = await run([{ok: false, down: true}, {ok: true}]);
  assert.deepEqual([down.said, down.asked], [['down'], 1]);
  await down.recheck();
  assert.equal(down.note.hidden, true, 'unsaid once it answers');
});
