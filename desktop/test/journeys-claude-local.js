// Apply with Claude by where the data is (#5639, found by the AI code review): loaded by unit/main/journeys.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as apply from '../lib/apply.js';

const url = 'https://www.jobs.ch/en/vacancies/detail/1/';

test('journey: data on this computer and no Notion key: the press starts a Claude session; data in Notion still asks for Notion', async () => {
  const launched = [], launch = async (_, urls) => { launched.push(urls); return urls.length; };
  const press = store => apply.claudeOne({settings: () => ({store}), secret: () => ''}, url, launch, () => '/usr/local/bin/claude', async () => ({ok: true}));
  assert.match((await press('notion')).error, /Notion/);
  assert.deepEqual(launched, []);
  assert.deepEqual(await press('sqlite'), {ok: true});
  assert.deepEqual(launched, [[url]]);
});
