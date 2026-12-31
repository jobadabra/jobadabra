// Journey: two computers share one Notion; a start closes its own quiet run and leaves the other computer's alone (31 Dec 2026).
// Why: the owner's other computer fell asleep mid-run and this Mac closed its row, which then read "stopped unexpectedly".
import assert from 'node:assert/strict';
import {test} from 'node:test';

test('scenario: the other computer sleeps mid-run, this Mac starts: its row is left alone, and reads "didn\'t finish", never an error here', async () => {
  const history = await import('../lib/run-history.js'), {noteOpened} = await import('../lib/opened-rows.js'), {failureHead} = await import('../renderer/run-status.js');
  const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();   // clock: relative the reader asks the real clock
  const page = id => ({id, url: `https://app.notion.com/p/${id}`, created_time: ago(240), last_edited_time: ago(240), properties: {Started: {date: {start: ago(240)}},
    Mode: {select: {name: 'prep'}}, Status: {select: {name: 'Running'}}, Trigger: {select: {name: 'Mac schedule'}}, Summary: {rich_text: []}}});
  const mine = page('1'.repeat(32)), theirs = page('2'.repeat(32)), written = [], files = {};
  const storage = {secret: () => 'token', settings: () => ({notionIds: {NOTION_CRON_RUNS_DB: 'db'}}), readText: name => files[name], writeText: (name, text) => { files[name] = text; }};
  noteOpened(storage, mine.url);   // what the engine's "Cronjob run logged:" line does on this computer
  const fetcher = async (url, init) => {
    if (init.method === 'PATCH') written.push(String(url).split('/').pop());
    const body = init.method === 'POST' ? {results: [mine, theirs]} : mine;
    return {ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), headers: new Map()};
  };
  await history.closeQuiet(storage, {fetcher, locals: []});
  assert.deepEqual(written, [mine.id]);
  const shown = (await history.list(storage, {fetcher})).find(run => run.notionUrl === theirs.url);
  assert.equal(failureHead(shown, 'Application preparation').problem, 'lost');
});
