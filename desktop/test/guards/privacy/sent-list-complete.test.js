// Guard: privacy — without it a usage event can leave the computer and be missing from Settings → "See what's sent" ("Every kind of data we send is listed below, with the latest examples. Nothing hidden.").
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import * as analytics from '../../../lib/analytics.js';
import {create as createTelemetry} from '../../../lib/telemetry.js';

function setup({fail = false} = {}) {
  const files = {}, settings = {}, posted = [];
  const storage = {settings: () => settings, saveSettings: next => Object.assign(settings, next), readText: name => files[name], writeText: (name, text) => { files[name] = text; }};
  const telemetry = createTelemetry(storage, {version: '1'});
  const sender = analytics.create({key: 'k', installId: 'i', version: '1.0.0', timers: false, listed: events => telemetry.noteSent(events),
    fetcher: async (url, init) => { posted.push(...JSON.parse(init.body).batch); return {ok: !fail}; }});
  return {sender, telemetry, posted, files};
}

test('every usage event that leaves is in the list, exactly as sent, and none is queued as a report', async () => {
  const {sender, telemetry, posted, files} = setup();
  for (const event of analytics.EVENTS) sender.track(event, {result: 'pending'});
  while (sender.pending()) await sender.flush();
  assert.equal(posted.length, analytics.EVENTS.length);
  const listed = telemetry.shown().map(item => JSON.stringify(item));
  for (const sent of posted) assert.ok(listed.includes(JSON.stringify(sent)), `${sent.event} left without a line in "See what's sent"`);
  assert.doesNotMatch(Object.values(files).join(''), /"queue":\[\{/);
});

test('a busy event never pushes a rare one off the list, and a retried send is listed once', async () => {
  const {sender, telemetry} = setup({fail: true});
  sender.track('submit_press', {result: 'pending'});
  await sender.flush();
  await sender.flush();
  for (let i = 0; i < 40; i++) sender.track('ui_click', {x: i});
  await sender.flush();
  const names = telemetry.shown().map(item => item.event);
  assert.equal(names.filter(name => name === 'submit_press').length, 1);
  assert.equal(names.filter(name => name === 'ui_click').length, 10);
});

// The list is complete only while there is one way out and it is wired to the list.
test('only lib/analytics.js sends usage events, and every sender it makes is given the list', () => {
  const lib = new URL('../../../lib/', import.meta.url);
  const sources = readdirSync(lib).filter(name => name.endsWith('.js')).map(name => [name, readFileSync(new URL(name, lib), 'utf8')]);
  assert.deepEqual(sources.filter(([, text]) => text.includes('/batch/')).map(([name]) => name), ['analytics.js']);
  for (const [name, text] of sources) for (const call of text.match(/analyticsLib\.create\(\{.*/g) || []) assert.match(call, /listed:/, `${name} makes a sender with no list`);
});

test('a retried batch with more than ten of one kind keeps the newest ten', () => {
  const {telemetry} = setup();
  const batch = Array.from({length: 20}, (_, i) => ({event: 'ui_click', timestamp: `2030-01-01T00:00:${String(i).padStart(2, '0')}.000Z`, properties: {x: i}}));
  telemetry.noteSent(batch);
  telemetry.noteSent(batch);
  assert.deepEqual(telemetry.shown().map(item => item.properties.x), [19, 18, 17, 16, 15, 14, 13, 12, 11, 10]);
});
