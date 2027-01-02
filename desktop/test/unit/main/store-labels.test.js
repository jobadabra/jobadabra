// A moved account's data is on our servers: what reports say about the store must not call it Notion or this Mac (3 Jan 2027).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {storeRoute} from '../../../lib/continue-report.js';
import {cleanProblem, SIGNALS} from '../../../lib/problem-report.js';

test('a report of a moved account says "server"', () => {
  assert.deepEqual(['server', 'sqlite', 'notion', undefined].map(store => storeRoute({store})), ['server', 'sqlite', 'notion', 'notion']);
  assert.equal(cleanProblem({signal: SIGNALS.find(signal => signal !== 'state'), store: 'server'}).store, 'server');
});
