// Guard: data and privacy — what is made after a move reaches the account without being asked for, and an account that has not moved is never called (lib/account-carry.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {readIn, startAccountCarry} from '../../../lib/account-carry.js';

function setup({store = 'server', token = 'DT1.x', moving = false} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-carrywhen-')), state = {at: 1000, changed: false, failed: [], runs: 0};
  const storage = {dir, path: name => path.join(dir, name), settings: () => ({store}), secret: name => (name === 'JOBADABRA_DEVICE_TOKEN' ? token : 'acc_made_up')};
  const one = startAccountCarry({storage, every: () => null, now: () => state.at, moving: () => moving, log: () => {}, changed: () => state.changed,
    carry: async () => { state.runs += 1; return {up: [], down: [], failed: state.failed}; }});
  const after = async ms => { await new Promise(done => setImmediate(done)); state.at += ms; await one.tick(); return state.runs; };   // the start run finishes first
  return {state, after};
}

test('at the start, within a minute of a change, and every ten minutes; quiet otherwise', async () => {
  const {state, after} = setup();
  assert.equal(state.runs, 1);
  assert.equal(await after(60_000), 1);
  state.changed = true;
  assert.equal(await after(60_000), 2);
  state.changed = false;
  for (let minute = 0; minute < 9; minute++) await after(60_000);
  assert.equal(state.runs, 2);
  assert.equal(await after(60_000), 3);
});

test('after a sleep it runs at once', async () => {
  const {after} = setup();
  await after(60_000);
  assert.equal(await after(4 * 60_000), 2);
});

test('a run that failed is not asked again every minute', async () => {
  const {state, after} = setup();
  state.changed = true; state.failed = [{name: 'x', error: '429'}];
  assert.equal(await after(60_000), 2);
  assert.equal(await after(60_000), 2);
  assert.equal(await after(9 * 60_000), 3);
});

test('an account that has not moved, a signed-out computer and a move in progress are never asked about', async () => {
  for (const given of [{store: 'notion'}, {store: 'sqlite'}, {token: ''}, {moving: true}]) {
    const {state, after} = setup(given);
    await after(60_000); await after(20 * 60_000);
    assert.equal(state.runs, 0, JSON.stringify(given));
  }
});

test('a read-in and a look never run at once, whichever starts first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-carryonce-')), log = [], open = [];
  const storage = {dir, path: name => path.join(dir, name), settings: () => ({store: 'server'}), secret: name => (name === 'JOBADABRA_DEVICE_TOKEN' ? 'DT1.x' : 'acc_made_up')};
  const carry = who => () => { log.push(`${who} starts`); return new Promise(done => open.push(() => { log.push(`${who} ends`); done({up: [], down: [], failed: []}); })); };
  const next = () => new Promise(done => setImmediate(done));
  const one = startAccountCarry({storage, every: () => null, log: () => {}, changed: () => true, carry: carry('look')});
  const read = readIn(storage, {carry: carry('read-in')});   // while the first look is still under way
  await next(); open.shift()(); await next();
  await one.tick();   // while the read-in is under way: nothing starts
  open.shift()(); await read;
  assert.deepEqual(log, ['look starts', 'look ends', 'read-in starts', 'read-in ends']);
});
