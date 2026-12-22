// A108 (a live view frozen on the form from before the Send): one line when pictures stop while the page moved on, or are sent and not painted; a still page writes nothing.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registerLiveViewHandlers} from '../../../lib/live-view-handlers.js';
import {createQuietWatch} from '../../../renderer/live-frames.js';

const tick = () => new Promise(done => setImmediate(done));

async function view(t) {
  t.mock.timers.enable({apis: ['setTimeout', 'Date']});
  const calls = new Map(), lines = [], listeners = [];
  let page = 'form';
  const cdp = {on: (event, fn) => { if (event === 'Page.screencastFrame') listeners.push(fn); }, detach: async () => {},
    send: async method => (method === 'Runtime.evaluate' ? {result: {value: page}} : {})};
  registerLiveViewHandlers({storage: {path: () => ''}, ipcMain: {handle: (name, fn) => calls.set(name, fn)}, toWindow: () => {}, page: async () => 'ws://page', openCdp: async () => cdp,
    attach: async () => {}, log: (area, words, facts) => { if (words === 'live view froze') lines.push(facts); }});
  assert.deepEqual(await calls.get('liveOpen')({}, 'ready-1'), {ok: true});
  const rest = async () => { t.mock.timers.tick(300); await tick(); };
  return {lines, rest, quiet: ms => calls.get('liveQuiet')({}, 'ready-1', ms), picture: () => { for (const fn of listeners) fn({}); }, becomes: next => { page = next; }};
}

test('a page that is only still writes nothing', async t => {
  const live = await view(t);
  live.picture(); await live.rest();
  t.mock.timers.tick(20000);
  assert.equal(await live.quiet(20000), false);
  assert.deepEqual(live.lines, []);
});

test('the page moved on and no picture came: one line of codes, nothing of the page', async t => {
  const live = await view(t);
  live.picture(); await live.rest();
  live.becomes('Thank you for applying to Northwind');
  t.mock.timers.tick(20000);
  assert.equal(await live.quiet(20000), true);
  assert.deepEqual(live.lines, [{session: 'ready-1', quietS: 20, stage: 'before', sentSince: false, pageChanged: true}]);
  assert.doesNotMatch(JSON.stringify(live.lines), /Northwind|Thank you/);
});

test('pictures still sent while the screen painted none: the freeze is on the screen side', async t => {
  const live = await view(t);
  t.mock.timers.tick(20000);
  live.picture(); await live.rest();
  assert.equal(await live.quiet(20000), true);
  assert.deepEqual([live.lines[0].sentSince, live.lines[0].pageChanged], [true, false]);
});

test('the screen asks only after the quiet, again while the page is still, and once per freeze', async () => {
  let at = 1000, watching = true, answer = false;
  const asked = [];
  const watch = createQuietWatch({watching: () => watching, now: () => at, check: async ms => { asked.push(ms); return answer; }});
  const look = async add => { at += add; watch.look(); await tick(); };
  watch.painted();
  await look(14000);
  assert.deepEqual(asked, [], 'a short pause is nothing');
  await look(1000); await look(5000); await look(5000);
  assert.deepEqual(asked, [15000, 25000], 'still: asked again 10 s later, not at every look');
  answer = true;
  await look(10000); await look(60000);
  assert.equal(asked.length, 3, 'one line for one freeze');
  watch.painted(); await look(15000);
  assert.equal(asked.length, 4, 'the next picture starts a new one');
  watching = false; await look(60000);
  watching = true; await look(1000); await look(14000);
  assert.equal(asked.length, 4, 'time with the view hidden is not quiet time');
});
