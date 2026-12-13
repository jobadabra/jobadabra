// Which navigations keep a tab the app's when a redirect replaced the app's mark (extension/redirect-mark.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchRedirectedMarks} from '../../../../extension/redirect-mark.js';
import {parseMark, stripMark} from '../../../../extension/tab-pages.js';

const MARKED = 'https://jobs.example.test/job/1#jobpilotto-fill=s1', LANDED = 'https://hub.example.test/job/1#from=%2Fjob%2F1', REDIRECT = ['server_redirect'];
/** The watch on a fake Chrome: before and commit play one navigation's events; `claimed` holds what it handed on. */
function rig() {
  const on = {}, claimed = [], event = name => ({addListener: fn => { on[name] = fn; }});
  watchRedirectedMarks({claim: (...args) => claimed.push(args), chrome: {webNavigation: {onBeforeNavigate: event('before'), onCommitted: event('commit')}, tabs: {onRemoved: event('removed')}}});
  const before = (url, more = {}) => on.before({frameId: 0, tabId: 7, url, ...more});
  const commit = (url, transitionQualifiers = [], more = {}) => on.commit({frameId: 0, tabId: 7, url, transitionQualifiers, ...more});
  return {before, commit, removed: on.removed, claimed};
}

test('a server redirect that replaced the mark: the tab is claimed once, with the session and the site\'s own address', () => {
  const r = rig();
  r.before(MARKED); r.commit(LANDED, REDIRECT);
  assert.equal(r.claimed.length, 1);
  const [tab, address] = r.claimed[0];
  assert.deepEqual([tab, parseMark(address), stripMark(address)], [7, 's1', LANDED]);
  r.commit(LANDED, REDIRECT);
  assert.equal(r.claimed.length, 1, 'a later page is not this navigation');
});

for (const [name, play] of [
  ['the mark survived the redirect', r => { r.before(MARKED); r.commit('https://hub.example.test/job/1#jobpilotto-fill=s1', REDIRECT); }],
  ['no redirect by the server', r => { r.before(MARKED); r.commit(LANDED, ['client_redirect']); }],
  ['an address without the mark came in between', r => { r.before(MARKED); r.before('https://other.example.test/'); r.commit(LANDED, REDIRECT); }],
  ['a page the person opened', r => { r.before('https://jobs.example.test/job/1'); r.commit(LANDED, REDIRECT); }],
  ['a frame inside the page', r => { r.before(MARKED, {frameId: 3}); r.commit(LANDED, REDIRECT); }],
  ['another tab', r => { r.before(MARKED); r.commit(LANDED, REDIRECT, {tabId: 8}); }],
  ['the tab was closed', r => { r.before(MARKED); r.removed(7); r.commit(LANDED, REDIRECT); }],
]) test(`not claimed: ${name}`, () => { const r = rig(); play(r); assert.deepEqual(r.claimed, []); });

test('without the permission to see navigations nothing is watched', () => { watchRedirectedMarks({claim: () => assert.fail('claimed'), chrome: {}}); });
