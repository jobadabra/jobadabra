// Every key or token row of Settings that can say "it did not work" has its connection's Report button (renderer/pages/connect-report.js LINES).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = file => fs.readFileSync(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');

test('each connection key row is wired to Report', () => {
  const lines = read('pages/connect-report.js').split('const LINES = {')[1].split('};')[0];
  const rows = [...read('index.html').matchAll(/data-secret="([A-Z_]+)"/g)].map(found => found[1]).filter(name => !/SERPAPI|BRAVE/.test(name));   // search keys: saved, nothing is connected
  assert.ok(rows.length >= 6);
  assert.deepEqual(rows.filter(name => !lines.includes(`${name}:`)), []);
});
