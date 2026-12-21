// The update's download (lib/update-download.js): how far it is, a stand-still said at 15 s and ended at 2 min, a lost connection, and a stop that leaves nothing behind. A hand-fed body and a pinned clock.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {downloadTo, stopped} from '../../../lib/update-download.js';

const turn = () => new Promise(resolve => setImmediate(resolve));
const turns = async (n = 20) => { for (let i = 0; i < n; i++) await turn(); };
const sizeOf = file => (fs.existsSync(file) ? fs.statSync(file).size : -1);

function download(t, {length = 100, size = 0, signal} = {}) {
  t.mock.timers.enable({apis: ['setInterval', 'Date'], now: 1_000_000});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-download-')), file = path.join(dir, 'update.zip'), said = [];
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  let feed, request, given = 0;
  const body = new ReadableStream({start(controller) { feed = controller; }});
  const fetcher = async (_url, options) => { request = options.signal; return new Response(body, {headers: length ? {'content-length': String(length)} : {}}); };
  const done = downloadTo(file, 'https://example.test/app.zip', {fetcher, size, signal, onProgress: state => said.push(state)});
  done.catch(() => {});
  return {done, file, said, give: async n => { given += n; feed.enqueue(new Uint8Array(n)); for (let i = 0; i < 100_000 && sizeOf(file) < given; i++) await turn(); await turns(); }, end:   // give waits for the disk itself, not for a count of turns
      () => feed.close(), cut: error => feed.error(error), aborted: () => request.aborted,
    seconds: async n => { for (let i = 0; i < n; i++) { t.mock.timers.tick(1000); await turn(); } }};
}

test('it says the bytes of the total as they come, at most twice a second, and the file is whole at the end', async t => {
  const run = download(t);
  await turns();
  await run.give(30);
  await run.give(10);
  assert.deepEqual(run.said, [{bytes: 30, total: 100, quiet: 0}], 'the second one came in the same half second');
  await run.seconds(1);
  await run.give(60); run.end();
  await run.done;
  assert.deepEqual(run.said.at(-1), {bytes: 100, total: 100, quiet: 0});
  assert.equal(fs.statSync(run.file).size, 100);
});

test('a stand-still is said at 15 s, counts on, and is over at the next byte', async t => {
  const run = download(t);
  await turns(); await run.give(30);
  await run.seconds(14);
  assert.equal(run.said.at(-1).quiet, 0);
  await run.seconds(1);
  assert.deepEqual(run.said.at(-1), {bytes: 30, total: 100, quiet: 15});
  await run.seconds(25);
  assert.equal(run.said.at(-1).quiet, 40);
  await run.give(1);
  assert.deepEqual(run.said.at(-1), {bytes: 31, total: 100, quiet: 0});
  await run.give(69); run.end(); await run.done;
});

test('two minutes without a byte end it: the request is dropped and no half file stays', async t => {
  const run = download(t);
  await turns(); await run.give(30);
  await run.seconds(119);
  assert.equal(run.aborted(), false);
  await run.seconds(1);
  await assert.rejects(run.done, error => error.why === 'lost' && !stopped(error));
  assert.deepEqual([run.aborted(), fs.existsSync(run.file)], [true, false]);
});

test('a server that never answers is ended the same way', async t => {
  t.mock.timers.enable({apis: ['setInterval', 'Date']});
  const said = [], done = downloadTo('/nowhere/update.zip', 'https://example.test/app.zip', {fetcher: () => new Promise(() => {}), size: 100, onProgress: state => said.push(state)});
  done.catch(() => {});
  t.mock.timers.tick(15_000);
  assert.deepEqual(said.at(-1), {bytes: 0, total: 100, quiet: 15});
  t.mock.timers.tick(105_000);
  await assert.rejects(done, {why: 'lost'});
});

test('a connection that breaks, or a file shorter than announced, is a lost connection and never a finished file', async t => {
  const broken = download(t);
  await turns(); await broken.give(30); broken.cut(new TypeError('terminated'));
  await assert.rejects(broken.done, {why: 'lost', message: 'terminated'});
  assert.equal(fs.existsSync(broken.file), false);
  t.mock.timers.reset();
  const short = download(t, {length: 0, size: 100});
  await turns(); await short.give(40); short.end();
  await assert.rejects(short.done, {why: 'lost'});
  assert.equal(fs.existsSync(short.file), false);
});

test('a stop ends the request and the timer at once, leaves no file, and is not a failure', async t => {
  const stop = new AbortController(), run = download(t, {signal: stop.signal});
  await turns(); await run.give(30);
  stop.abort();
  await assert.rejects(run.done, stopped);
  assert.deepEqual([run.aborted(), fs.existsSync(run.file)], [true, false]);
  const before = run.said.length;
  await run.seconds(30);
  assert.equal(run.said.length, before, 'nothing is said after the stop');
});
