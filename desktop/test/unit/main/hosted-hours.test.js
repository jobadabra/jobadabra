// "How often" reaches the Always on schedule (ap 2/6, 11 Nov 2026; owner: "replicate the entire functionality/settings on the Always on as it's on the local"): the chosen hours go to the site at turn-on and on a change, once, never while off.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {hoursOf, pushSchedule, state, turnOn, turnOff} from '../../../lib/hosted-search.js';
import {strictSetSecret} from '../../strict-set-secret.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FREE = 'JPF1.install-0001.tok';
function store(settings = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-hours-')), mine = {...settings};
  fs.mkdirSync(path.join(dir, 'config'));
  return {settings: () => mine, saveSettings: patch => Object.assign(mine, patch), secret: name => (name === 'ANTHROPIC_API_KEY' ? FREE : ''), setSecret: strictSetSecret(), path: name => path.join(dir, name)};
}
const site = ({knowsOff = true} = {}) => {
  const calls = [];
  return {calls, fetcher: async (url, init = {}) => { calls.push({key: `${init.method || 'GET'} ${new URL(url).pathname}`, body: init.body && JSON.parse(init.body)}); return Response.json({ok: true, state: 'on', ...(knowsOff && init.body ? {freqHours: JSON.parse(init.body).freqHours} : {freqHours: 24})}); }};
};
const hours = calls => calls.filter(call => call.key === 'PUT /api/hosted/schedule').map(call => call.body.freqHours);

test('turn-on carries the chosen hours; the default is 4 and "Only when I ask" is 0', async () => {
  const mine = site();
  assert.deepEqual(hoursOf(store({schedule: {search: 6}})), {freqHours: 6});
  assert.deepEqual(hoursOf(store()), {freqHours: 4});
  assert.deepEqual(hoursOf(store({schedule: {search: 0}})), {freqHours: 0});
  const settings = store({schedule: {search: 12}});
  assert.equal((await turnOn(settings, {email: 'me@example.com'}, {fetcher: mine.fetcher})).ok, true);
  assert.deepEqual(hours(mine.calls), [12]);
  assert.equal(state(settings).hoursHeld, 12);
});

test('a change while on is sent once; the same hours again, and any change while off, send nothing', async () => {
  const mine = site(), settings = store({schedule: {search: 12}});
  await turnOn(settings, {email: 'me@example.com'}, {fetcher: mine.fetcher});
  mine.calls.length = 0;
  assert.equal((await pushSchedule(settings, {fetcher: mine.fetcher})).skipped, true);   // unchanged
  settings.saveSettings({schedule: {search: 8}});
  assert.equal((await pushSchedule(settings, {fetcher: mine.fetcher})).ok, true);
  assert.equal((await pushSchedule(settings, {fetcher: mine.fetcher})).skipped, true);
  assert.deepEqual(hours(mine.calls), [8]);
  await turnOff(settings, {fetcher: mine.fetcher});
  mine.calls.length = 0;
  settings.saveSettings({schedule: {search: 3}});
  assert.equal((await pushSchedule(settings, {fetcher: mine.fetcher})).skipped, true);
  assert.deepEqual(hours(mine.calls), []);
});

// Owner, 13 Dec 2026, asked whether our servers should stop too: "Yes, stop them there too (Recommended)". Replaces the rule of 11 Nov (Off stayed on this Mac).
test('"Only when I ask" reaches our servers once, also for a person who chose it before this version', async () => {
  for (const hoursHeld of [6, 0]) {
    const mine = site(), settings = store({schedule: {search: 0}, hostedSearch: {on: true, hoursHeld}});
    assert.equal((await pushSchedule(settings, {fetcher: mine.fetcher})).ok, true);
    assert.equal((await pushSchedule(settings, {fetcher: mine.fetcher})).skipped, true);
    assert.deepEqual(hours(mine.calls), [0]);
    settings.saveSettings({schedule: {search: 8}});
    await pushSchedule(settings, {fetcher: mine.fetcher});
    assert.deepEqual(hours(mine.calls), [0, 8]);
  }
});

test('turned on with "Only when I ask": the 0 goes with it', async () => {
  const mine = site(), settings = store({schedule: {search: 0}});
  await turnOn(settings, {email: 'me@example.com'}, {fetcher: mine.fetcher});
  assert.equal((await pushSchedule(settings, {fetcher: mine.fetcher})).skipped, true);
  assert.deepEqual(hours(mine.calls), [0]);
});

test('a site that does not know 0 hours yet is asked again at the next start', async () => {
  const mine = site({knowsOff: false}), settings = store({schedule: {search: 0}, hostedSearch: {on: true, hoursHeld: 6}});
  await pushSchedule(settings, {fetcher: mine.fetcher});
  await pushSchedule(settings, {fetcher: mine.fetcher});
  assert.deepEqual(hours(mine.calls), [0, 0]);
});

test('a refused push is not remembered, so the next start sends it again', async () => {
  const settings = store({schedule: {search: 6}, hostedSearch: {on: true, hoursHeld: 4}});
  const refused = async () => Response.json({ok: false, error: 'no'}, {status: 500});
  assert.equal((await pushSchedule(settings, {fetcher: refused})).ok, false);
  assert.equal(state(settings).hoursHeld, 4);
});

// Until 23 Dec 2026 the site kept a trial's daily limit instead of the hours chosen, so a person who bought Pro stayed daily: every install sends its hours once more.
test('hours sent before the site kept the chosen number are sent once more, then not again', async () => {
  const mine = site(), settings = store({schedule: {search: 4}, hostedSearch: {on: true, hoursSent: 4}});
  assert.equal((await pushSchedule(settings, {fetcher: mine.fetcher})).ok, true);
  assert.equal((await pushSchedule(settings, {fetcher: mine.fetcher})).skipped, true);
  assert.deepEqual(hours(mine.calls), [4]);
});
