// A run starting in the background keeps the run you selected in Recent activity; only starting one yourself moves the panel to it (6 Oct 2026, CI activity suite).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';

test('the live log handler never clears the selected run; the buttons that start a run do', () => {
  const jobs = fs.readFileSync(new URL('../../../renderer/pages/jobs.js', import.meta.url), 'utf8');
  const onLog = jobs.slice(jobs.indexOf('window.pilot.onLog('), jobs.indexOf("$('search-status')"));
  assert.ok(onLog.length > 50, 'the onLog handler was found');
  assert.doesNotMatch(onLog, /selectedRun\s*=\s*null/, 'a background run must not move the panel away from the run being read');
  const start = jobs.slice(jobs.indexOf('async function runSearch('), jobs.indexOf('async function runSearch(') + 400);
  assert.match(start, /followStart\('search'\)/, 'a search started from a button follows the run it starts');
  assert.match(jobs, /\$\('refresh'\)\.addEventListener\('click', \(\) => startSearch\(\)\)/, 'Refresh starts it through startSearch');
  const strategy = fs.readFileSync(new URL('../../../renderer/pages/rescore-run.js', import.meta.url), 'utf8');
  assert.match(strategy, /startSearch\(\{reason: 'rescore'/, 'Re-score starts the search the same way, saying why');
});

test("the run card's own buttons move the panel to the run they start (owner, 15 Dec 2026: the banner stayed after Use Built-in AI)", () => {
  const activity = fs.readFileSync(new URL('../../../renderer/pages/activity.js', import.meta.url), 'utf8');
  const buttons = ['activity-warnings-fix', 'activity-warnings-again'].map(id => activity.slice(activity.indexOf(`$('${id}').addEventListener`), activity.indexOf(`$('${id}').addEventListener`) + 700));
  const starters = new Set(buttons.flatMap(handler => [...handler.matchAll(/void (\w+)\(/g)].map(found => found[1])));
  assert.ok(starters.has('startScoreQueue'), `the buttons' starters: ${[...starters].join(', ')}`);
  const jobs = fs.readFileSync(new URL('../../../renderer/pages/jobs.js', import.meta.url), 'utf8');
  for (const name of starters) {
    const at = jobs.indexOf(`export async function ${name}(`);
    assert.ok(at >= 0, `${name} is in pages/jobs.js`);
    const before = jobs.slice(at, jobs.indexOf('window.pilot.refresh(', at));
    assert.match(before, /followStart\('today'\)/, `${name}: the panel stays on the finished run, its banner still there`);
    assert.match(before, /refreshActivity/, `${name}: the panel is not read again until the run ends`);
  }
});
