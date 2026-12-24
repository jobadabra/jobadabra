// The Jobs list during a run: live on the Jobs page, once a minute behind another page, not at all in a hidden window, never two reads at once, and the last change is never lost.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PAGE_MS, WINDOW_MS, createListReload} from '../../../renderer/list-reload.js';

const READ_MS = 10000;   // one read of the list on the owner's Mac, 24 Dec 2026: 7 to 13 s
/** A counted store on a clock the test moves; `w.seen`: where the person is. */
function world(t, seen) {
  t.mock.timers.enable({apis: ['setTimeout', 'Date']});
  const w = {seen, reads: 0, running: 0, most: 0, painted: 0, version: 0};
  w.list = createListReload({seen: () => w.seen, read: async () => {
    w.reads += 1; w.running += 1; w.most = Math.max(w.most, w.running);
    const version = w.version;
    await new Promise(done => { setTimeout(done, READ_MS); });
    w.running -= 1; w.painted = version;
  }});
  w.change = () => { w.version += 1; w.list.changed(); };
  w.pass = async ms => { for (let at = 0; at < ms; at += 1000) { t.mock.timers.tick(1000); for (let i = 0; i < 6; i += 1) await null; } };
  /** 12 minutes of scoring, a new score every 6 s, as in the owner's log. */
  w.scoring = async () => { for (let i = 0; i < 120; i += 1) { w.change(); await w.pass(6000); } };
  return w;
}

test('a hidden window reads nothing during 12 minutes of scoring, and once when it is shown', async t => {
  const w = world(t, '');
  await w.scoring();
  assert.equal(w.reads, 0);
  w.seen = 'window'; w.list.shown();
  await w.pass(WINDOW_MS * 3);
  assert.deepEqual([w.reads, w.painted], [1, w.version]);
});

test('behind another page: at most one a minute, and the last change is read', async t => {
  const w = world(t, 'window');
  await w.scoring();
  await w.pass(WINDOW_MS * 2);
  assert.ok(w.reads >= 9 && w.reads <= 12, String(w.reads));
  assert.deepEqual([w.most, w.painted], [1, w.version]);
});

test('on the Jobs page: the first change at once, then live, with a pause after each read, and never two at once', async t => {
  const w = world(t, 'page');
  w.change(); await w.pass(1000);
  assert.equal(w.reads, 1);
  await w.scoring();
  await w.pass(PAGE_MS + READ_MS * 2);
  assert.ok(w.reads >= 30 && w.reads <= 38, String(w.reads));
  assert.deepEqual([w.most, w.painted], [1, w.version]);
});

test('opening the Jobs page does not wait for the minute; a list read for another reason leaves nothing owed', async t => {
  const w = world(t, 'window');
  w.change(); await w.pass(READ_MS + 1000);
  w.change(); await w.pass(PAGE_MS);
  assert.equal(w.reads, 1);
  w.seen = 'page'; w.list.shown(); await w.pass(1000);
  assert.equal(w.reads, 2);
  await w.pass(READ_MS + 1000);
  w.change(); w.list.fresh();
  await w.pass(WINDOW_MS * 2);
  assert.equal(w.reads, 2);
});

test('a read that fails is no end: the next change is read', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'Date']});
  let reads = 0;
  const list = createListReload({seen: () => 'page', read: async () => { reads += 1; throw new Error('Notion is slow'); }});
  for (let i = 0; i < 2; i += 1) { list.changed(); t.mock.timers.tick(PAGE_MS); for (let n = 0; n < 8; n += 1) await null; }
  assert.equal(reads, 2);
});
