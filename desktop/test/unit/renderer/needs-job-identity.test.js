// Checks the identity shown for live applications and checked jobs in Needs you.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot.state = async () => ({settings: {}});
const doc = globalThis.document;
const find = doc.getElementById.bind(doc);
doc.getElementById = id => {
  const existing = find(id);
  if (existing) return existing;
  const node = Object.assign(doc.createElement('div'), {id});
  doc.body.append(node);
  return node;
};
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const {init, paintReady} = await import('../../../renderer/pages/ready-tab.js');
const {paintNeeds} = await import('../../../renderer/pages/needs-list.js');
const {shared} = await import('../../../renderer/pages/shared.js');
const box = doc.getElementById('ap-needs-sections');
init({sessions: () => [], logo: () => null, open: {dismissing: () => false}});

const check = {eligible: true, simple: false, questions: ['Why this role?'], match: {missing: [{kind: 'answer', label: 'Why this role?'}], unjudged: 0, unnamed: 0}};
const checked = (slug, fields) => ({url: `https://jobs.example.test/roles/${slug}`, title: 'Platform Engineer', status: 'saved', check, ...fields});
const shown = key => [...box.querySelectorAll('li')].find(row => row.dataset.key === key)?.querySelector('.ss-row-top')?.textContent ?? '';

test('similar checked and live jobs show a consistent company, each city and each stable job code', () => {
  const london = checked('london', {company: 'NORTHWIND', location: 'London', code: 'a102bcde'});
  const berlin = checked('berlin', {company: 'northwind', location: 'Berlin', code: 'b903ef12'});
  const live = {key: 'session-1', title: 'Platform Engineer', step: ['Continue', {}], company: 'Northwind', location: 'Berlin', code: 'c807ab35', press() {}};
  shared.allJobs = [london, berlin];
  paintReady();
  paintNeeds(box, [live, ...shared.needRows]);
  assert.match(shown(london.url), /^Northwind · London · #a102bcde(?: · |$)/);
  assert.match(shown(berlin.url), /^Northwind · Berlin · #b903ef12(?: · |$)/);
  assert.equal(shown(live.key), 'Northwind · Berlin · #c807ab35');

  shared.allJobs = [berlin, london];
  paintReady();
  paintNeeds(box, [...shared.needRows, {...live, key: 'session-2'}]);
  assert.match(shown(london.url), /^Northwind · London · #a102bcde(?: · |$)/);
  assert.equal(shown('session-2'), 'Northwind · Berlin · #c807ab35');
});

test('absent identity fields leave only the available values and brand styling survives', () => {
  const empty = {key: 'old-session', step: ['Continue', {}], company: ' ', location: ' ', code: '', press() {}};
  const withHost = {...empty, key: 'session-with-address', url: 'https://www.careers.example.test/posting', code: 'd710cba5'};
  const branded = checked('new', {company: 'iExample', code: '765abc12'});
  const slug = checked('slug', {company: 'iexample'});
  shared.allJobs = [slug, branded];
  paintReady();
  paintNeeds(box, [empty, withHost, ...shared.needRows]);
  assert.equal(shown(empty.key), '');
  assert.equal(shown(withHost.key), 'careers.example.test · #d710cba5');
  assert.match(shown(branded.url), /^iExample · #765abc12(?: · |$)/);
  assert.match(shown(slug.url), /^iExample(?: · |$)/);
});

test('a refreshed check repaints when only job identity changed', () => {
  const job = checked('refresh', {company: 'northwind'});
  shared.allJobs = [job];
  paintReady();
  let paints = 0;
  doc.addEventListener('applying-stage', () => { paints++; });
  shared.allJobs = [{...job, company: 'Northwind', location: 'Berlin', code: '2e156f42'}];
  paintReady();
  assert.equal(paints, 1);
  paintReady();
  assert.equal(paints, 1);
});
