// A refused-site pass never waits for an answer that already came or never comes (owner, 26 Oct 2026: "it hangs. its stuck": the panel sat on
// "0 of 1 · Airbase · Next" for 15 minutes). The extension reads the sites at once, while the pass's task may wait its turn behind Find jobs
// (one task at a time, lib/pipeline-queue.js): the Airbase page came back at 02:32, the pass only started at 02:43 and waited for it.
// clock: mocked; the pass's time limits move only when a test ticks them, so a slow machine changes nothing (a 3 s limit failed on a Windows runner, 3 Jan 2027). A pass that waits on a limit never finishes here.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {queue, outcome, passRunning} from '../../../lib/refused-reads.js';
import * as now from '../../../lib/refused-now.js';

beforeEach(() => now.press());   // a pass follows the person's press

const storageWith = settings => { const kept = {...settings}; return {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), kept}; };
const SITE = {url: 'https://jobs.coop.ch', name: 'Coop', kind: 'employer'};
const run = async (_storage, args) => ({stdout: JSON.stringify(args[1] === 'refused-queue' ? {ok: true, sites: [SITE]} : {ok: true, state: 'empty', name: 'Coop', jobs: 0})});

function laterTurn() {   // the task waits until go() is called: another task holds the lane
  const lines = [];
  let go, done;
  const turn = new Promise(resolve => { go = resolve; });
  const finished = new Promise(resolve => { done = resolve; });
  const work = (_s, _kind, _log, fn) => turn.then(() => fn(line => lines.push(line))).then(ok => { done(ok); });
  return {lines, work, go: () => go(), finished};
}

test('a page that comes back before the pass gets its turn is kept, and the pass ends as soon as its turn comes', {timeout: 60000}, async t => {   // the limit is only a backstop for a hang
  t.mock.timers.enable({apis: ['setTimeout']});   // no time passes: only its turn can end the pass
  const storage = storageWith({}), lane = laterTurn();
  await queue(storage, {run, work: lane.work});
  await outcome(storage, {url: SITE.url, status: 200, html: '<html></html>', title: 't'}, {run});
  lane.go();
  assert.equal(await lane.finished, false, 'the task ended (no site read jobs), not still waiting');
  assert.ok(!passRunning());
  assert.ok(lane.lines.includes('  ▸ stopped · Coop · no jobs found'), lane.lines.join('|'));
});

test('a site the browser never answers for ends the pass with its reason, in seconds', {timeout: 60000}, async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const storage = storageWith({}), lane = laterTurn();
  await queue(storage, {run, work: lane.work, siteMs: 30});
  lane.go();
  t.mock.timers.tick(29);
  assert.ok(passRunning(), 'still waiting just before the site\'s time is up');
  t.mock.timers.tick(1);
  assert.equal(await lane.finished, false);
  assert.ok(!passRunning(), 'the pass is over');
  assert.ok(lane.lines.some(line => /^ {2}▸ stopped · Coop · no answer from your browser/.test(line)), lane.lines.join('|'));
  const late = await outcome(storage, {url: SITE.url, status: 200, html: '<html></html>', title: 't'}, {run});
  assert.equal(late.stop, true, 'the extension is told to read no further site');
});
