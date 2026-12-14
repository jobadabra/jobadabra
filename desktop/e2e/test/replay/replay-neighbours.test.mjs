// Guard: release — without it a recorded page is judged on a neighbour's tab, answers or menu turn, and main goes red on a case that is right (main at 2c22aeac, run 49377478299).
// lib/replay-browser.mjs: several cases share one browser. No browser here.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {namesHost} from '../../lib/replay-lines.mjs';
import {caseForRequest, nextRunnable, ownsTab} from '../../lib/replay-browser.mjs';

const tabAt = url => ({url: () => url});

test('a neighbour\'s tab that is just opening is not the case\'s page; a tab its own page opened is', () => {
  const tab = tabAt('https://jobs.example.com/apply'), neighbour = tabAt('about:blank'), unknown = tabAt('about:blank'), popup = tabAt('about:blank');
  const scope = {tab, hosts: ['jobs.example.com'], alone: false, caseTabs: new Set([tab, neighbour]), placed: open => open === popup};
  assert.deepEqual([tab, neighbour, unknown, popup, tabAt('https://jobs.example.com/next')].map(open => ownsTab(open, scope)), [true, false, false, true, true]);
  assert.equal(ownsTab(unknown, {...scope, alone: true}), true, 'alone: every tab is the case\'s');
});

test('a menu or pop-up ask names no url: it goes to the case whose page holds its words, never to a neighbour\'s answer', () => {
  const route = '/extension/pick-choice', slow = {hosts: ['a.example'], words: 'degree bachelorsdegree', answer: {[route]: () => 'slow'}, item: {}};
  const visa = {hosts: ['b.example'], words: 'righttowork ihavetherighttowork ineedavisa', answer: {[route]: () => 'visa'}, item: {}};
  const langs = {hosts: ['c.example'], words: 'languages english spanish', answer: {}, item: {}};
  const live = [slow, visa, langs], ask = body => caseForRequest(live, route, JSON.stringify(body));
  assert.equal(ask({label: 'Right to work', options: ['I have the right to work', 'I need a visa']}), visa);
  assert.equal(ask({label: 'Languages', options: ['English', 'Spanish']}), langs, 'the case has no such answer: none is given, as when it runs alone');
  assert.equal(ask({label: 'Words of no page', options: []}), slow, 'no page holds them: the first that answers, as before');
  assert.equal(ask({url: 'https://b.example/x', label: 'Degree'}), visa, 'a named host comes first');
});

test('a case marked alone starts only when no other runs, and nothing starts beside it', () => {
  const one = host => ({pages: [{url: `https://${host}/apply`}]}), alone = {...one('a.example'), alone: 'holds the menu turn'}, b = one('b.example'), c = one('c.example');
  assert.equal(nextRunnable([alone, b], new Set(['c.example']), [c]), 1);
  assert.equal(nextRunnable([alone], new Set(['c.example']), [c]), -1);
  assert.equal(nextRunnable([alone, b], new Set(), []), 0);
  assert.equal(nextRunnable([b], new Set(['a.example']), [alone]), -1);
});

test('a host inside a longer one is another site', () => {
  for (const text of ['https://jobs.beispiel.example/de', '"host":"jobs.beispiel.example"', 'x jobs.beispiel.example.ch jobs.beispiel.example', 'at jobs.beispiel.example.']) assert.equal(namesHost(text, 'jobs.beispiel.example'), true, text);
  for (const text of ['https://jobs.beispiel.example.ch/de', 'https://my-jobs.beispiel.example/', 'https://old.jobs.beispiel.example/', 'jobs.beispiel.examples']) assert.equal(namesHost(text, 'jobs.beispiel.example'), false, text);
});
