// Scenario (A165, owner 22 Dec 2026: "clicking 'I consent' on the live preview doesn't change the state"): the panel re-checks the form once after the person's own edit on a page that waits for them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';

globalThis.window = {};
await import('../../extension/panel-recheck.js');
const recheck = globalThis.window.__jobadabraRecheckAfterEdit;

function setup({waiting = true, busy = false} = {}) {
  const state = {waiting, busy, runs: 0, due: null, cleared: 0};
  const timers = {set: (fn, ms) => { state.due = {fn, ms}; return 1; }, clear: () => { state.cleared++; state.due = null; }};
  const edit = recheck({run: () => { state.runs++; }, waiting: () => state.waiting, busy: () => state.busy, timers});
  return {state, edit, fire: () => { const due = state.due; state.due = null; due?.fn(); }};
}

test("scenario: a person's edit on a page that waits for them re-checks once, 2.5 s after the last edit", () => {
  const {state, edit, fire} = setup();
  edit({isTrusted: true}); edit({isTrusted: true});
  assert.equal(state.due.ms, 2500);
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

test('scenario: review.js feeds the re-check what the person did: waiting state, the busy rule and both capture listeners', () => {
  const review = fs.readFileSync(new URL('../../extension/review.js', import.meta.url), 'utf8');
  assert.match(review, /waitsForPerson = handed;/, 'the panel records that the page waits for the person');
  assert.match(review, /__jobadabraRecheckAfterEdit\?\.\(\{run: \(\) => fill\(\), waiting: \(\) => waitsForPerson, busy: \(\) => filling \|\| stopped\}\)/, 'it runs Check again (fill), never during a fill or after Stop');
  assert.match(review, /addEventListener\('input', afterEdit, true\)/);
  assert.match(review, /addEventListener\('change', afterEdit, true\)/);
  assert.ok(fs.readFileSync(new URL('../../extension/panel-files.js', import.meta.url), 'utf8').includes("'panel-recheck.js'"), 'the helper is injected before review.js');
});

test("scenario: the default timers are called the way a window needs (never as methods of another object)", async () => {
  const real = {set: globalThis.setTimeout, clear: globalThis.clearTimeout}, calls = [];
  const strict = name => function (...args) { if (this !== undefined && this !== globalThis) throw new TypeError(`Illegal invocation: ${name}`); calls.push(name); return real[name === 'setTimeout' ? 'set' : 'clear'](...args); };
  globalThis.setTimeout = strict('setTimeout'); globalThis.clearTimeout = strict('clearTimeout');
  try {
    let runs = 0;
    const edit = recheck({run: () => { runs++; }, waiting: () => true, busy: () => false, wait: 5});
    edit({isTrusted: true}); edit({isTrusted: true});
    await new Promise(done => real.set(done, 30));
    assert.equal(runs, 1);
    assert.deepEqual(calls.slice(0, 4), ['clearTimeout', 'setTimeout', 'clearTimeout', 'setTimeout']);
  } finally { globalThis.setTimeout = real.set; globalThis.clearTimeout = real.clear; }
});
