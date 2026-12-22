// The bell's four rules (A197; owner, 22 Dec 2026, on the picture: "Yes, ship it"): one line per application, a line that no longer holds counts as read, the same words in a row once, an employer on every application line.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {keep, list} from '../../../lib/notice-history.js';

const NOW = Date.parse('2026-12-22T10:00:00Z'), MIN = 60000;
const A = 'https://jobs.example/acme/1', B = 'https://jobs.example/acme/2';
function store(jobs = [], files = {}) {
  if (jobs.length) files['view-cache/jobs.json'] = JSON.stringify({at: '2026-12-22T00:00:00Z', workspace: '', result: {jobs}});
  return {files, readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }, settings: () => ({})};
}
const session = (id, url, more = {}) => ({id, url, company: 'Acme', title: 'Engineer', outcome: '', background: null, ...more});
const about = (title, id, url, tone = 'warn') => ({title, body: '', tone, target: {view: 'sessions', session: id, ...(url ? {job: url} : {})}});
const titles = (s, sessions) => list(s, NOW + 100 * MIN, sessions).items.map(item => [item.title, item.read]);
const old = (n, title, target, tone = 'warn') => ({id: `o${n}`, at: NOW - n * MIN, title, body: '', tone, kind: '', read: false, target});

test('A197: a newer line about the same application replaces the older one, by its address or its code', () => {
  const s = store([{code: 'c1', url: A}]), sessions = [session('s1', A)];
  keep(s, about('Acme: answers needed', 's1', A), NOW, sessions);
  keep(s, {title: 'Acme: CV ready', body: '', target: {view: 'jobs', job: 'c1'}}, NOW + MIN, sessions);
  assert.deepEqual(titles(s, sessions), [['Acme: CV ready', false]]);
});

test('A197: two jobs at the same employer stay two lines', () => {
  const s = store(), sessions = [session('s1', A), session('s2', B)];
  keep(s, about('Acme: answers needed', 's1', A), NOW, sessions);
  keep(s, about('Acme: ready to send', 's2', B), NOW + MIN, sessions);
  assert.equal(titles(s, sessions).length, 2);
});

test('A197: the list already kept is cleaned at the first read: one per application, sent or removed ones read, repeated words once', () => {
  const to = (id, url) => ({view: 'sessions', session: id, job: url});
  const s = store([], {'notices.json': JSON.stringify({items: [
    old(1, 'Acme: answers needed', to('s1', A)), old(2, 'Acme: answers needed', to('s1', A)), old(3, 'Focus', {view: 'focus'}, 'info'), old(4, 'Focus', {view: 'focus'}, 'info'),
    old(5, 'Fabrikam: ready to send', to('sent', B)), old(6, 'Globex: needs you', to('gone', 'https://jobs.example/globex')), old(7, 'Search done', {run: 1}, 'info')]})});
  const sessions = [session('s1', A), session('sent', B, {company: 'Fabrikam', outcome: 'submitted'})];
  assert.deepEqual(titles(s, sessions), [['Acme: answers needed', false], ['Focus', false], ['Fabrikam: ready to send', true], ['Globex: needs you', true], ['Search done', false]]);
  assert.equal(JSON.parse(s.files['notices.json']).items.length, 5, 'kept that way');
});

test('A197: a "may have been sent" line stays unread while its answer is open, whatever the job list says', () => {
  const s = store([{code: 'c1', url: A, status: 'applied'}], {'notices.json': JSON.stringify({items: [old(1, 'Acme: may have been sent', {view: 'sessions', session: 's1', job: A})]})});
  assert.deepEqual(titles(s, [session('s1', A, {background: {reason: 'submission_outcome_unknown'}})]), [['Acme: may have been sent', false]]);
});

test('A197: the news that it was sent is not read by being about a sent application', () => {
  const s = store([{code: 'c1', url: A, status: 'applied'}]);
  keep(s, {title: 'Acme: applied', body: '', tone: 'good', target: {view: 'jobs', job: 'c1'}}, NOW, []);
  assert.deepEqual(titles(s, []), [['Acme: applied', false]]);
});

test('A197: a line about an application that names no employer gets one, at the first read too', () => {
  const s = store([], {'notices.json': JSON.stringify({items: [old(1, 'Application ready for review', {view: 'sessions', session: 's1', job: A})]})});
  assert.deepEqual(titles(s, [session('s1', A)]), [['Acme: Application ready for review', false]]);
});
