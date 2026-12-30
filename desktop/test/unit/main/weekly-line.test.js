// The Monday report's last block, the app's half (lib/weekly-line.js; owner, 13 Dec 2026): which runs carry it, and when it counts as shown.
// Guard: data — only a fixed name and a count are passed, the same names the engine knows (src/ai/try_line.py), and a slow or failed read never holds a scheduled run.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {afterEach, test} from 'node:test';
import {CATALOG} from '../../../lib/fact-catalog.js';
import {HINTS} from '../../../lib/feature-hints.js';
import {setWeekly, weeklyLine} from '../../../lib/weekly-line.js';

const MONDAY = new Date('2026-12-14T07:00:00Z'), SCHEDULED = ['src.daily', '--mode', 'scheduled', '--insight'], DUE = ['src.daily', '--mode', 'insight', '--if-due'];
const record = {name: 'record', env: 'record'};
afterEach(() => setWeekly(null));

test('only the run that may make the Monday report carries the name', async () => {
  setWeekly({pick: () => record, sent() {}});
  const env = async (args, now = MONDAY) => (await weeklyLine(args, {now})).env;
  assert.deepEqual(await env(SCHEDULED), {JOBADABRA_TRY: 'record'});
  assert.deepEqual(await env(DUE), {JOBADABRA_TRY: 'record'});
  assert.deepEqual(await env(SCHEDULED, new Date('2026-12-15T07:00:00Z')), {}, 'Tuesday');
  for (const args of [['src.daily', '--mode', 'scheduled'], ['src.daily', '--mode', 'insight'], ['src', 'scout']]) assert.deepEqual(await env(args), {}, args.join(' '));
});

test('it counts as shown only once the engine says the report went out with it', async () => {
  const sent = [];
  setWeekly({pick: () => record, sent: name => sent.push(name)});
  const line = await weeklyLine(SCHEDULED, {now: MONDAY});
  line.after('Insight: not due\n'); line.after(undefined);
  assert.deepEqual(sent, []);
  line.after('Search analysis: saving it…\r\nWeekly line sent: record\r\nWeekly report sent: x\r\n');
  assert.deepEqual(sent, ['record']);
});

test('nothing to name, a failed pick, a slow one, the demo: no line, and the run goes on', async () => {
  const none = async pick => { setWeekly(pick && {pick, sent() {}}); return (await weeklyLine(SCHEDULED, {now: MONDAY, waitMs: 1})).env; };
  for (const pick of [() => null, () => { throw new Error('store'); }, async () => { throw new Error('store'); }, () => new Promise(() => {}), null]) assert.deepEqual(await none(pick), {});
});

test('the engine knows every name the app can pass, and where [Open] goes is a view the app opens', () => {
  const engine = fs.readFileSync(new URL('../../../../src/ai/try_line.py', import.meta.url), 'utf8');
  for (const [name, hint] of Object.entries(HINTS)) if (!hint.many && !hint.once) assert.match(engine, new RegExp(`'${name}': '(jobs|interviews)'`), name);
  for (const {id} of CATALOG) assert.ok(engine.includes(`'${id}'`), id);
});
